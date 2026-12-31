import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  collectFrontmatterAssetCandidates,
  collectMarkdownAssetCandidates,
  isLocalRelativeAssetCandidate,
} from "../deck/assets";
import { readFrontmatter, splitSlideSources } from "../deck/frontmatter";
import { CompileError } from "../deck/model";
import { extractMdxCommentSpeakerNotes } from "../deck/speaker-notes";
import { visibleWarnings } from "../deck/warnings";
import { extractDeckPrelude } from "../generator/mdx-module-generator";
import { builtInSlideComponents } from "../renderer/jsx-renderer";
import { resolveDeckFiles } from "../routing/file-routing";
import type { ResolvedDeckFile } from "../routing/file-routing";
import { closestName } from "../shared/suggest";
import { compileDeckModules, findClientEntryModule, findComponentModule } from "./compile-decks";
import type { CompileDecksInput } from "./compile-decks";
import { readComponentExports, readComponentUses } from "./component-usage";
import type { ComponentExports } from "./component-usage";
import { listFiles } from "./local-deck-io";
import { normalizeDeckRoot, normalizePath } from "./path-utils";

export interface DeckDiagnostic {
  /** Errors stop the deck from compiling. Warnings compile but may not render as intended. */
  severity: "error" | "warning";
  code: string;
  message: string;
  hint?: string;
  sourcePath?: string;
  /** 1-based slide number. */
  slide?: number;
}

export interface CheckDecksResult {
  /** False when any diagnostic is an error. */
  ok: boolean;
  decks: string[];
  diagnostics: DeckDiagnostic[];
}

export type CheckDecksInput = Omit<
  CompileDecksInput,
  "out" | "refreshOgp" | "resolveOgp" | "devReload" | "liveReloadPath"
>;

/** Compiles every deck in memory and reports all problems found, without writing files. */
export async function checkDecks(input: CheckDecksInput): Promise<CheckDecksResult> {
  const root = normalizeDeckRoot(input.root);
  const paths = await listFiles(input.cwd, join(input.cwd, root));
  const decks = resolveDeckFiles(paths, root, { markdown: Boolean(input.markdown) });
  const diagnostics: DeckDiagnostic[] = [];

  for (const deck of decks) {
    const found: DeckDiagnostic[] = [];
    try {
      // One deck at a time, so a broken deck does not hide problems in the others.
      const compiled = await compileDeckModules({ ...input, out: ".hono-decks" }, (slug) => slug === deck.slug);
      for (const summary of compiled.result.decks) {
        for (const { slideIndex, ...warning } of visibleWarnings(summary)) {
          found.push({
            severity: "warning",
            ...warning,
            ...(slideIndex === undefined ? {} : { slide: slideIndex + 1 }),
          });
        }
      }
      found.push(...(await inspectSource(input.cwd, root, deck, paths)));
    } catch (error) {
      found.push(compileFailure(error, deck.sourcePath));
    }
    found.sort((a, b) => (a.slide ?? 0) - (b.slide ?? 0));
    diagnostics.push(...found.map((item) => ({ ...item, sourcePath: deck.sourcePath })));
  }

  return {
    ok: diagnostics.every(({ severity }) => severity !== "error"),
    decks: decks.map(({ sourcePath }) => sourcePath),
    diagnostics,
  };
}

function compileFailure(error: unknown, sourcePath: string): DeckDiagnostic {
  const message = error instanceof Error ? error.message : String(error);
  const slide = message.includes(sourcePath) ? / slide (\d+):/.exec(message)?.[1] : undefined;
  return {
    severity: "error",
    code: error instanceof CompileError ? error.code : "compile-error",
    message,
    ...(slide ? { slide: Number(slide) } : {}),
  };
}

async function inspectSource(
  cwd: string,
  root: string,
  deck: ResolvedDeckFile,
  paths: string[],
): Promise<DeckDiagnostic[]> {
  const { attrs, body } = readFrontmatter(await readFile(join(cwd, deck.sourcePath), "utf8"));
  const isMdx = deck.sourcePath.endsWith(".mdx");
  const { prelude, body: content } = isMdx ? extractDeckPrelude(body) : { prelude: "", body };
  const readExports = async (path: string | undefined): Promise<ComponentExports | undefined> => {
    if (path === undefined) return undefined;
    const source = await readFile(join(cwd, path), "utf8");
    // The app's bundler decides whether the module is valid; unreadable syntax only limits the check.
    return attempt(() => readComponentExports(source)) ?? { names: new Map(), complete: false };
  };
  const isDirectory = deck.kind === "directory";
  const server = isDirectory && isMdx ? await readExports(findComponentModule(paths, root, deck.slug)) : undefined;
  const client = isDirectory && isMdx ? await readExports(findClientEntryModule(paths, root, deck.slug)) : undefined;

  return splitSlideSources(content).flatMap((source, index) => {
    const slide = readFrontmatter(source);
    const slideBody = extractMdxCommentSpeakerNotes(slide.body).body;
    const frontmatter = index === 0 ? { ...attrs, ...slide.attrs } : slide.attrs;
    const found = isDirectory ? missingAssets(cwd, deck, slideBody, frontmatter) : [];
    if (isMdx) found.push(...(attempt(() => componentProblems(slideBody, prelude, server, client)) ?? []));
    return found.map((item) => ({ ...item, slide: index + 1 }));
  });
}

function attempt<T>(run: () => T): T | undefined {
  try {
    return run();
  } catch {
    return undefined;
  }
}

function missingAssets(
  cwd: string,
  deck: ResolvedDeckFile,
  body: string,
  frontmatter: Record<string, unknown>,
): DeckDiagnostic[] {
  const directory = deck.sourcePath.slice(0, deck.sourcePath.lastIndexOf("/"));
  const candidates = new Set([
    ...collectMarkdownAssetCandidates(withoutCode(body)),
    ...collectFrontmatterAssetCandidates(frontmatter.image),
  ]);
  return [...candidates].flatMap((candidate): DeckDiagnostic[] => {
    if (!isLocalRelativeAssetCandidate(candidate) || !looksLikeAsset(candidate)) return [];
    const path = normalizePath(join(directory, decodePath(candidate.replace(/[?#].*$/, ""))));
    if (deck.assetPaths.includes(path)) return [];
    const exists = existsSync(join(cwd, path));
    const near = closestName(
      path.slice(path.lastIndexOf("/") + 1),
      deck.assetPaths.map((asset) => asset.slice(asset.lastIndexOf("/") + 1)),
    );
    return [
      {
        severity: "warning",
        code: exists ? "asset-outside-assets" : "missing-asset",
        message: exists
          ? `Asset "${candidate}" is outside ${directory}/assets/, so it is not published.`
          : `Asset "${candidate}" was not found.`,
        hint: exists
          ? `Move it to ${directory}/assets/ and reference it as ./assets/….`
          : near
            ? `Did you mean "${near}"?`
            : `Put the file under ${directory}/assets/ and reference it as ./assets/….`,
      },
    ];
  });
}

function looksLikeAsset(value: string): boolean {
  return /^(?:\.\/)?assets\//.test(value) || /\.(?:png|jpe?g|gif|svg|webp|avif|mp4|webm|pdf)(?:[?#].*)?$/i.test(value);
}

/** Paths in code samples are text, not references. */
function withoutCode(markdown: string): string {
  return markdown
    .replace(/^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\2[`~]*[ \t]*$/gm, "")
    .replace(/`[^`\n]*`/g, "");
}

function decodePath(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function componentProblems(
  body: string,
  prelude: string,
  server: ComponentExports | undefined,
  client: ComponentExports | undefined,
): DeckDiagnostic[] {
  const builtIns = Object.keys(builtInSlideComponents);
  return readComponentUses(body, prelude).flatMap(({ name, client: clientProp }): DeckDiagnostic[] => {
    const kind = server?.names.get(name);
    if (kind === undefined) {
      if (builtIns.includes(name) || server?.complete === false) return [];
      const near = closestName(name, [...builtIns, ...(server?.names.keys() ?? [])]);
      return [
        {
          severity: "warning",
          code: "unknown-component",
          message: `Component <${name}> is not defined for this deck.`,
          hint: client?.names.has(name)
            ? `Also export ${name} from components/index.tsx as { client: true, component }.`
            : near
              ? `Did you mean <${near}>?`
              : `Export ${name} from components/index.tsx, or ignore this if createDecks({ components }) provides it.`,
        },
      ];
    }
    if (client?.names.has(name) && !clientProp && (kind === "function" || kind === "definition")) {
      return [
        {
          severity: "warning",
          code: "island-not-enabled",
          message: `Component <${name}> has a client version but never becomes interactive.`,
          hint: `In components/index.tsx, export ${name} as { client: true, component }.`,
        },
      ];
    }
    return [];
  });
}

/** Terminal report grouped by deck. */
export function formatDiagnostics(result: CheckDecksResult): string[] {
  const lines: string[] = [];
  let current: string | undefined;
  for (const { severity, code, message, hint, sourcePath, slide } of result.diagnostics) {
    if (sourcePath !== current) {
      if (lines.length) lines.push("");
      if (sourcePath) lines.push(sourcePath);
      current = sourcePath;
    }
    lines.push(`  ${slide === undefined ? "deck" : `slide ${slide}`}  ${severity}  ${message} [${code}]`);
    if (hint) lines.push(`    Hint: ${hint}`);
  }
  if (lines.length) lines.push("");
  const count = (severity: DeckDiagnostic["severity"]) =>
    result.diagnostics.filter((item) => item.severity === severity).length;
  const errors = count("error");
  const warnings = count("warning");
  lines.push(
    `Checked ${result.decks.length} ${result.decks.length === 1 ? "deck" : "decks"}: ` +
      `${errors} ${errors === 1 ? "error" : "errors"}, ${warnings} ${warnings === 1 ? "warning" : "warnings"}.`,
  );
  return lines;
}
