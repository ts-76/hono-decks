import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { Plugin } from "esbuild";
import type { Hono } from "hono";
import { contentTypeForPath } from "../deck/assets";
import type { AssetRef } from "../deck/model";
import type { ConfiguredDecks, DecksOptions } from "../server/define-decks";
import { escapeHtml } from "../shared/html";
import { normalizeMountPath } from "../shared/path-text";
import { compileDeckModules } from "./compile-decks";
import type { CompileDecksInput, DeckModuleCompilation } from "./compile-decks";
import { dirname, normalizeRelativePath } from "./path-utils";

export interface ExportDecksInput extends Omit<CompileDecksInput, "devReload" | "liveReloadPath"> {
  /** Directory that receives the exported files. Existing files are overwritten, never removed. */
  out: string;
  /** Decks to export. Defaults to every deck that is not a draft. */
  slugs?: string[];
  /** URL prefix of the host, such as "/my-repo" on GitHub Pages. */
  base?: string;
  /** Also export presenter pages, which contain the speaker notes. */
  presenter?: boolean;
  /** Write one self-contained presentation file per deck instead of a site. */
  single?: boolean;
}

export interface ExportDecksResult {
  /** Written files, relative to the working directory. */
  files: string[];
  /** Remote resources the exported pages still load, by deck slug. */
  remote: Record<string, string[]>;
}

const CLIENT_PATH = "/_assets/client.js";

interface DeckApp {
  request(path: string): Promise<Response>;
  mountPath: string;
  deckPath(slug: string): string;
}

/** Renders decks to static files. Runtime options passed to the app's own `createDecks()` do not apply. */
export async function exportDecks(input: ExportDecksInput): Promise<ExportDecksResult> {
  if (input.single && input.presenter) throw new Error("--single exports only the presentation; remove --presenter.");
  const out = normalizeRelativePath(input.out, "Output directory");
  const base = normalizeMountPath(input.base ?? "/").replace(/\/$/, "");
  const mountPath = normalizeMountPath(`${base}${normalizeMountPath(input.mountPath ?? `/${input.root}`)}`);
  const compileInput = { ...input, mountPath, out: ".hono-decks-export" };

  const wanted = input.slugs?.length ? new Set(input.slugs) : undefined;
  const compiled = await compileDeckModules(compileInput, (slug) => !wanted || wanted.has(slug));
  const decks = compiled.result.decks;
  for (const slug of wanted ?? []) {
    const deck = decks.find((item) => item.slug === slug);
    if (!deck) throw new Error(`Deck not found: ${slug}`);
    if (deck.meta.draft) throw new Error(`Deck ${slug} is a draft. Set draft: false to export it.`);
  }
  const published = decks.filter((deck) => !deck.meta.draft);
  if (published.length === 0) throw new Error("No decks to export.");

  const files = new Map<string, string | Uint8Array>();
  const remote: Record<string, string[]> = {};
  if (input.single) {
    for (const { slug } of published) {
      // Compile each deck alone, so its file does not carry the islands of other decks.
      const own = decks.length === 1 ? compiled : await compileDeckModules(compileInput, (name) => name === slug);
      const file = await singleFile(await loadDeckApp(input.cwd, own, false), own, slug);
      files.set(`${slug}.html`, file.html);
      remote[slug] = file.remote;
    }
  } else {
    const app = await loadDeckApp(input.cwd, compiled, Boolean(input.presenter));
    const target = (path: string) => decodeURIComponent(path.slice(base.length)).replace(/^\/+/, "");
    const page = async (path: string): Promise<string> => {
      const html = await (await app.request(path)).text();
      files.set([target(path), "index.html"].filter(Boolean).join("/"), html);
      return html;
    };
    await page(app.mountPath);
    for (const { slug, assets } of published) {
      const path = app.deckPath(slug);
      const surfaces = [
        "",
        "/render",
        "/presentation",
        "/print",
        "/overview",
        ...(input.presenter ? ["/presenter"] : []),
      ];
      const pages = [];
      for (const surface of surfaces) pages.push(await page(`${path}${surface}`));
      for (const asset of assets) {
        if (asset.type === "local") files.set(target(asset.publicPath), assetBytes(asset));
      }
      remote[slug] = remoteResources(pages.join("\n"));
    }
    const clientPath = `${app.mountPath === "/" ? "" : app.mountPath}${CLIENT_PATH}`;
    if ([...files.values()].some((content) => typeof content === "string" && content.includes(`src="${clientPath}"`))) {
      files.set(target(clientPath), await bytes(app, clientPath));
    }
  }

  // Write only after every page rendered, so a failure leaves the previous export intact.
  const written: string[] = [];
  for (const [path, content] of files) {
    const file = `${out}/${normalizeRelativePath(path, "Exported file")}`;
    await mkdir(join(input.cwd, dirname(file)), { recursive: true });
    await writeFile(join(input.cwd, file), content);
    written.push(file);
  }
  return { files: written, remote };
}

/** The compiler reads every local asset from disk. */
function assetBytes({ body, sourcePath }: AssetRef): Uint8Array {
  if (body instanceof Uint8Array) return body;
  throw new Error(`Could not read asset ${sourcePath}`);
}

async function bytes(app: DeckApp, path: string): Promise<Uint8Array> {
  return new Uint8Array(await (await app.request(path)).arrayBuffer());
}

/** Bundles the in-memory compiler output with the deck components and loads it in this process. */
async function loadDeckApp(cwd: string, compiled: DeckModuleCompilation, presenter: boolean): Promise<DeckApp> {
  const result = await build({
    absWorkingDir: cwd,
    stdin: {
      contents: `export { createDecks } from ${JSON.stringify(resolve(cwd, compiled.result.routerModulePath))};\nexport { Hono } from "hono";`,
      resolveDir: cwd,
      sourcefile: "hono-decks-export.ts",
      loader: "ts",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "es2022",
    jsx: "automatic",
    jsxImportSource: "hono/jsx",
    // Bundled CommonJS dependencies may still call require() for Node built-ins.
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    loader: { ".css": "empty", ".svg": "dataurl", ".png": "dataurl", ".jpg": "dataurl", ".webp": "dataurl" },
    logLevel: "silent",
    plugins: [memoryModules(cwd, compiled)],
  });
  const directory = await mkdtemp(join(tmpdir(), "hono-decks-export-"));
  try {
    const file = join(directory, "decks.mjs");
    await writeFile(file, result.outputFiles[0]!.contents);
    const module = (await import(pathToFileURL(file).href)) as {
      createDecks(options: DecksOptions): ConfiguredDecks;
      Hono: new () => Hono;
    };
    const options = { client: { path: CLIENT_PATH }, ...(presenter ? {} : { presenter: false as const }) };
    const mount = (dev: boolean) => {
      const decks = module.createDecks({ ...options, dev });
      return { decks, app: new module.Hono().route(decks.mountPath, decks.router()) };
    };
    const { decks, app } = mount(false);
    return {
      mountPath: decks.mountPath,
      deckPath: (slug) => decks.paths(slug).viewer,
      async request(path) {
        const response = await app.request(path);
        if (response.ok) return response;
        // Production responses hide the reason; ask the development router for it.
        const reason = response.status === 500 ? await (await mount(true).app.request(path)).text() : response.status;
        throw new Error(`Could not export ${path}: ${reason}`);
      },
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function memoryModules(cwd: string, compiled: DeckModuleCompilation): Plugin {
  const modules = new Map(compiled.modules.map((file) => [resolve(file.path), file.content]));
  return {
    name: "hono-decks-memory",
    setup(context) {
      context.onResolve({ filter: /^hono-decks(?:\/advanced)?$/ }, ({ path }) => ({
        path: runtimeEntry(path === "hono-decks" ? "mod" : "advanced"),
      }));
      context.onResolve({ filter: /^[./]/ }, async ({ path, importer, namespace, resolveDir, kind }) => {
        const generated = namespace === "hono-decks";
        const target = resolve(generated ? dirname(importer) : resolveDir || cwd, path);
        const found = [target, `${target}.js`, `${target}.ts`].find((candidate) => modules.has(candidate));
        if (found) return { path: found, namespace: "hono-decks" };
        // Generated modules live in a directory that does not exist, so resolve deck sources by absolute path.
        return generated ? context.resolve(target, { resolveDir: cwd, kind }) : undefined;
      });
      context.onLoad({ filter: /.*/, namespace: "hono-decks" }, ({ path }) => ({
        contents: modules.get(path),
        loader: path.endsWith(".ts") ? "ts" : "js",
        resolveDir: cwd,
      }));
    },
  };
}

function runtimeEntry(name: "mod" | "advanced"): string {
  const built = fileURLToPath(new URL(`./${name}.js`, import.meta.url));
  return existsSync(built) ? built : fileURLToPath(new URL(`../${name}.ts`, import.meta.url));
}

const CLIENT_SCRIPT = /<script data-hono-decks-client-entry[^>]*><\/script>/;

async function singleFile(
  app: DeckApp,
  compiled: DeckModuleCompilation,
  slug: string,
): Promise<{ html: string; remote: string[] }> {
  let html = await (await app.request(`${app.deckPath(slug)}/presentation`)).text();
  const remote = remoteResources(html);
  // Page scripts mention the attribute only in selectors, without a value.
  const hasIslands = /\sdata-hono-(?:decks|md)-island="/.test(html);
  if (hasIslands && CLIENT_SCRIPT.test(html)) {
    const client = await (await app.request(`${app.mountPath === "/" ? "" : app.mountPath}${CLIENT_PATH}`)).text();
    const inline = client.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
    html = html.replace(CLIENT_SCRIPT, () => `<script type="module">${inline}</script>`);
  } else {
    html = html.replace(CLIENT_SCRIPT, "");
  }
  const assets = compiled.result.decks.flatMap((deck) => deck.assets.filter((asset) => asset.type === "local"));
  // Longest first: one public path can be the start of another.
  for (const asset of assets.sort((a, b) => b.publicPath.length - a.publicPath.length)) {
    const { publicPath } = asset;
    if (!html.includes(publicPath) && !html.includes(escapeHtml(publicPath))) continue;
    const data = Buffer.from(assetBytes(asset)).toString("base64");
    const url = `data:${mediaType(publicPath)};base64,${data}`;
    html = html.replaceAll(publicPath, () => url).replaceAll(escapeHtml(publicPath), () => url);
  }
  return { html, remote };
}

function mediaType(path: string): string {
  const extra: Record<string, string> = {
    avif: "image/avif",
    mp4: "video/mp4",
    webm: "video/webm",
    pdf: "application/pdf",
    woff2: "font/woff2",
  };
  return contentTypeForPath(path) ?? extra[path.split(".").at(-1)!.toLowerCase()] ?? "application/octet-stream";
}

/** Images, frames, scripts, and styles loaded from other origins. Plain links are not resources. */
function remoteResources(html: string): string[] {
  const urls = [
    ...[...html.matchAll(/<(?!a\b)[a-z][^>]*?\s(?:src|poster)="(https?:\/\/[^"]+)"/g)].map((match) => match[1]!),
    ...[...html.matchAll(/<link\b[^>]*\shref="(https?:\/\/[^"]+)"/g)].map((match) => match[1]!),
    ...[...html.matchAll(/url\((?:&quot;|["'])?(https?:\/\/[^"')&]+)/g)].map((match) => match[1]!),
  ];
  return [...new Set(urls.map((url) => url.replaceAll("&amp;", "&")))];
}
