import { existsSync, watch } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { compileDecks } from "./index";
import { loadDecksConfig } from "./config";
import { formatDeckWarnings } from "../deck/warnings";
import { checkDecks, formatDiagnostics } from "./check-decks";
import type { CheckDecksResult } from "./check-decks";
import { exportDecks } from "./export-decks";
import { dirname, normalizePath } from "./path-utils";

export interface RunHonoDecksCliInput {
  argv: string[];
  cwd: string;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
  /** Stops a long-running `compile --watch` command. */
  signal?: AbortSignal;
  /** Test/tooling hook for filesystem watching. */
  watchFileSystem?(
    this: void,
    path: string,
    options: { recursive: boolean },
    listener: (eventType: "rename" | "change", filename: string | null) => void,
  ): { close(): void };
}

export interface RunHonoDecksCliResult {
  exitCode: number;
}

interface CompileCommandOptions {
  configFile?: string;
  watch?: boolean;
  refreshOgp?: boolean;
}

interface CheckCommandOptions {
  configFile?: string;
  json?: boolean;
  strict?: boolean;
}

interface ExportCommandOptions {
  configFile?: string;
  out: string;
  base?: string;
  presenter?: boolean;
  single?: boolean;
  slugs: string[];
}

interface InitCommandOptions {
  configFile?: string;
  out?: string;
  framework?: "void" | "hono" | "honox";
  entry?: string;
  install?: boolean;
  adapter?: string;
}

const USAGE = `Usage:
  hono-decks init [--config <file>] [--out <file>]
  hono-decks init --framework <hono|honox|void> [--config <file>] [--entry <file>] [--install [--adapter <spec>]]
  hono-decks compile [--config <file>] [--watch] [--refresh-ogp]
  hono-decks check [--config <file>] [--json] [--strict]
  hono-decks export [slug...] [--out <dir>] [--base <path>] [--presenter | --single] [--config <file>]

Commands:
  init      Create decks/config.ts, the app-owned decks/index.ts, and a sample deck.
            Without --framework, decks are compiled to files by \`hono-decks compile\`
            (existing app scripts are prepared; add a source watcher hook as needed).
            With --framework, the existing
            Vite config gets the honoDecks() plugin and no compile step is needed.
  compile   Compile decks to the build.outDir from the config. Alias: build.
  check     Report problems in every deck, with hints, without writing files.
            Exits 1 when a deck does not compile.
  export    Write decks as static files. Drafts and speaker notes are left out.
            Options passed to createDecks() in the app do not apply.

Options:
  --config <file>          Config file. init: decks/config.ts; compile, check, export: package metadata or hono-decks.config.ts
  --out <path>             init: app-owned decks module. Default: decks/index.ts
                           export: output directory. Default: dist-decks
  --base <path>            export: URL prefix of the host, such as /my-repo on GitHub Pages.
  --presenter              export: include presenter pages, which contain the speaker notes.
  --single                 export: write one self-contained HTML file per deck.
  --json                   check: print the result as JSON.
  --strict                 check: also exit 1 on warnings.
  --framework <name>       init: integrate with an existing Vite app (hono, honox, or void).
  --entry <file>           init --framework hono: Hono app entry. Default: auto-detect.
  --install                init --framework void: install missing dependencies.
  --adapter <spec>         init --framework void --install: Hono Markdown adapter version or tarball.
  --watch                  compile: recompile when decks or the config change.
  --refresh-ogp            compile: refresh link card metadata from the network.
  -h, --help               Show this help.`;

export async function runHonoDecksCli(input: RunHonoDecksCliInput): Promise<RunHonoDecksCliResult> {
  const stdout = input.stdout ?? (() => undefined);
  const stderr = input.stderr ?? (() => undefined);
  const [command, ...args] = input.argv;

  if (!command || command === "--help" || command === "-h") {
    stdout(USAGE);
    return { exitCode: 0 };
  }

  if (command === "init") return runInitCommand(input, args, stdout, stderr);
  if (command === "check") return runCheckCommand(input, args, stdout, stderr);
  if (command === "export") return runExportCommand(input, args, stdout, stderr);
  if (command !== "compile" && command !== "build") {
    stderr(`Unknown command: ${command}`);
    stderr(USAGE);
    return { exitCode: 1 };
  }

  const parsed = parseCompileArgs(args);
  if (parsed.help) {
    stdout(USAGE);
    return { exitCode: 0 };
  }
  if (parsed.error) {
    stderr(parsed.error);
    stderr(USAGE);
    return { exitCode: 1 };
  }

  let codeFiles = new Set<string>();
  const compile = async (): Promise<{ root: string; configPath: string }> => {
    const loaded = await loadDecksConfig({ cwd: input.cwd, configFile: parsed.options.configFile });
    const loadedCodeFiles = new Set<string>();
    const manifest = await compileDecks({
      cwd: input.cwd,
      root: loaded.root,
      out: loaded.outDir,
      mountPath: loaded.config.mountPath,
      ogpCacheFile: loaded.ogpCacheFile,
      markdown: loaded.config.build?.markdown,
      devReload: loaded.config.build?.devReload,
      refreshOgp: parsed.options.refreshOgp,
      onCodeFile: (path) => {
        loadedCodeFiles.add(path);
        // A failed compile keeps the earlier files, so fixing any of them compiles again.
        codeFiles.add(path);
      },
    });
    codeFiles = loadedCodeFiles;
    stdout(`Compiled ${manifest.decks.length} decks to ${loaded.outDir}`);
    for (const line of formatDeckWarnings(manifest.decks)) stderr(`warning: ${line}`);
    return { root: loaded.root, configPath: loaded.path };
  };

  try {
    const initial = await compile();
    if (!parsed.options.watch) return { exitCode: 0 };
    stdout(`Watching ${initial.root} and ${relative(input.cwd, initial.configPath)}`);
    await watchAndCompile({
      ...input,
      root: initial.root,
      configPath: initial.configPath,
      compile,
      codeFiles: () => codeFiles,
      stderr,
    });
    return { exitCode: 0 };
  } catch (error) {
    stderr(error instanceof Error ? error.message : String(error));
    return { exitCode: 1 };
  }
}

async function runCheckCommand(
  input: RunHonoDecksCliInput,
  args: string[],
  stdout: (line: string) => void,
  stderr: (line: string) => void,
): Promise<RunHonoDecksCliResult> {
  const parsed = parseCheckArgs(args);
  if (parsed.help) {
    stdout(USAGE);
    return { exitCode: 0 };
  }
  if (parsed.error) {
    stderr(parsed.error);
    stderr(USAGE);
    return { exitCode: 1 };
  }

  let result: CheckDecksResult;
  try {
    const loaded = await loadDecksConfig({ cwd: input.cwd, configFile: parsed.options.configFile });
    result = await checkDecks({
      cwd: input.cwd,
      root: loaded.root,
      mountPath: loaded.config.mountPath,
      ogpCacheFile: loaded.ogpCacheFile,
      markdown: loaded.config.build?.markdown,
    });
  } catch (error) {
    // Keep JSON output parseable when no deck could be checked at all.
    const message = error instanceof Error ? error.message : String(error);
    result = { ok: false, decks: [], diagnostics: [{ severity: "error", code: "check-failed", message }] };
  }
  if (parsed.options.json) stdout(JSON.stringify(result, null, 2));
  else for (const line of formatDiagnostics(result)) stdout(line);
  return { exitCode: !result.ok || (parsed.options.strict && result.diagnostics.length > 0) ? 1 : 0 };
}

async function runExportCommand(
  input: RunHonoDecksCliInput,
  args: string[],
  stdout: (line: string) => void,
  stderr: (line: string) => void,
): Promise<RunHonoDecksCliResult> {
  const parsed = parseExportArgs(args);
  if (parsed.help) {
    stdout(USAGE);
    return { exitCode: 0 };
  }
  if (parsed.error) {
    stderr(parsed.error);
    stderr(USAGE);
    return { exitCode: 1 };
  }

  const { configFile, ...options } = parsed.options;
  try {
    const loaded = await loadDecksConfig({ cwd: input.cwd, configFile });
    const result = await exportDecks({
      ...options,
      cwd: input.cwd,
      root: loaded.root,
      mountPath: loaded.config.mountPath,
      ogpCacheFile: loaded.ogpCacheFile,
      markdown: loaded.config.build?.markdown,
    });
    stdout(`Exported ${result.files.length} ${result.files.length === 1 ? "file" : "files"} to ${options.out}`);
    if (options.presenter) stderr("warning: presenter pages include speaker notes. Do not publish them unprotected.");
    for (const [slug, urls] of Object.entries(result.remote)) {
      if (urls.length) stderr(`warning: ${slug} still loads ${urls.length} remote resource(s): ${urls.join(", ")}`);
    }
    return { exitCode: 0 };
  } catch (error) {
    stderr(error instanceof Error ? error.message : String(error));
    return { exitCode: 1 };
  }
}

async function watchAndCompile(
  input: RunHonoDecksCliInput & {
    root: string;
    configPath: string;
    compile(): Promise<{ root: string; configPath: string }>;
    /** Files outside the deck root that code blocks load. */
    codeFiles(): Set<string>;
    stderr(line: string): void;
  },
): Promise<void> {
  const watchFileSystem = input.watchFileSystem ?? watch;
  let watchedRoot = input.root;
  let deckWatcher: { close(): void };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let compiling = false;
  let queued = false;
  const codeWatchers = new Map<string, { close(): void }>();
  const watchCodeFiles = () => {
    const files = input.codeFiles();
    for (const [path, watcher] of codeWatchers) {
      if (files.has(path)) continue;
      watcher.close();
      codeWatchers.delete(path);
    }
    for (const path of files) {
      if (codeWatchers.has(path) || path.startsWith(`${watchedRoot}/`)) continue;
      // Watch the directory: editors often replace a file, which ends a watch on the file itself.
      const directory = dirname(join(input.cwd, path));
      if (!existsSync(directory)) continue;
      const name = basename(path);
      codeWatchers.set(
        path,
        watchFileSystem(directory, { recursive: false }, (_event, changed) => {
          if (!changed || String(changed) === name) schedule();
        }),
      );
    }
  };
  const run = async () => {
    if (compiling) {
      queued = true;
      return;
    }
    compiling = true;
    try {
      const next = await input.compile();
      if (next.root !== watchedRoot) {
        deckWatcher.close();
        watchedRoot = next.root;
        deckWatcher = watchFileSystem(join(input.cwd, watchedRoot), { recursive: true }, schedule);
      }
    } catch (error) {
      input.stderr(error instanceof Error ? error.message : String(error));
    } finally {
      watchCodeFiles();
      compiling = false;
      if (queued) {
        queued = false;
        await run();
      }
    }
  };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void run(), 75);
  };
  deckWatcher = watchFileSystem(join(input.cwd, watchedRoot), { recursive: true }, schedule);
  const configWatcher = watchFileSystem(input.configPath, { recursive: false }, schedule);
  watchCodeFiles();

  await new Promise<void>((resolve) => {
    if (input.signal?.aborted) return resolve();
    input.signal?.addEventListener("abort", () => resolve(), { once: true });
  });
  if (timer) clearTimeout(timer);
  deckWatcher.close();
  configWatcher.close();
  for (const watcher of codeWatchers.values()) watcher.close();
}

async function runInitCommand(
  input: RunHonoDecksCliInput,
  args: string[],
  stdout: (line: string) => void,
  stderr: (line: string) => void,
): Promise<RunHonoDecksCliResult> {
  const parsed = parseInitArgs(args);
  if (parsed.help) {
    stdout(USAGE);
    return { exitCode: 0 };
  }
  if (parsed.error) {
    stderr(parsed.error);
    stderr(USAGE);
    return { exitCode: 1 };
  }

  if (parsed.options.framework) {
    try {
      const { initializeVite } = await import("./init-vite");
      const sampleSlug = await initializeVite(
        input.cwd,
        parsed.options.framework,
        parsed.options.configFile,
        parsed.options.entry,
        parsed.options.install ? { adapter: parsed.options.adapter } : undefined,
      );
      stdout(
        `Initialized ${parsed.options.framework} decks at /decks/${sampleSlug}. Run your usual dev or build command; no manual compile is needed.`,
      );
      return { exitCode: 0 };
    } catch (error) {
      stderr(error instanceof Error ? error.message : String(error));
      return { exitCode: 1 };
    }
  }

  const configFile = normalizeOutputFile(parsed.options.configFile ?? "decks/config.ts");
  const out = normalizeOutputFile(parsed.options.out ?? "decks/index.ts");
  try {
    const created = await writeInitialFiles({ cwd: input.cwd, configFile, out });
    stdout(`Created ${created.join(", ")}.`);
    stdout(
      "Next: mount with app.route(decks.mountPath, decks.router()) and run your usual dev/build command. Custom builds can run `hono-decks compile`.",
    );
    return { exitCode: 0 };
  } catch (error) {
    stderr(error instanceof Error ? error.message : String(error));
    return { exitCode: 1 };
  }
}

function parseCompileArgs(args: string[]): { options: CompileCommandOptions; error?: string; help?: boolean } {
  const options: CompileCommandOptions = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--help" || arg === "-h") return { options, help: true };
    if (arg === "--watch") {
      options.watch = true;
      continue;
    }
    if (arg === "--refresh-ogp") {
      options.refreshOgp = true;
      continue;
    }
    if (arg === "--config") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) return { options, error: `Missing value for ${arg}` };
      options.configFile = value;
      index += 1;
      continue;
    }
    return { options, error: `Unknown option: ${arg}` };
  }
  return { options };
}

function parseCheckArgs(args: string[]): { options: CheckCommandOptions; error?: string; help?: boolean } {
  const options: CheckCommandOptions = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--help" || arg === "-h") return { options, help: true };
    if (arg === "--json") options.json = true;
    else if (arg === "--strict") options.strict = true;
    else if (arg === "--config") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) return { options, error: `Missing value for ${arg}` };
      options.configFile = value;
      index += 1;
    } else return { options, error: `Unknown option: ${arg}` };
  }
  return { options };
}

function parseExportArgs(args: string[]): { options: ExportCommandOptions; error?: string; help?: boolean } {
  const options: ExportCommandOptions = { out: "dist-decks", slugs: [] };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === "--help" || arg === "-h") return { options, help: true };
    if (arg === "--presenter") options.presenter = true;
    else if (arg === "--single") options.single = true;
    else if (arg === "--out" || arg === "--base" || arg === "--config") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) return { options, error: `Missing value for ${arg}` };
      if (arg === "--out") options.out = value;
      if (arg === "--base") options.base = value;
      if (arg === "--config") options.configFile = value;
      index += 1;
    } else if (arg.startsWith("-")) return { options, error: `Unknown option: ${arg}` };
    else options.slugs.push(arg);
  }
  return { options };
}

function parseInitArgs(args: string[]): { options: InitCommandOptions; error?: string; help?: boolean } {
  const options: InitCommandOptions = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--help" || arg === "-h") return { options, help: true };
    if (arg === "--install") {
      options.install = true;
      continue;
    }
    if (arg === "--adapter" || arg === "--config" || arg === "--out" || arg === "--framework" || arg === "--entry") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) return { options, error: `Missing value for ${arg}` };
      if (arg === "--framework") {
        if (value !== "void" && value !== "hono" && value !== "honox")
          return { options, error: `Unsupported framework: ${value}. Expected hono, honox, or void.` };
        options.framework = value;
      }
      if (arg === "--adapter") options.adapter = value;
      if (arg === "--config") options.configFile = value;
      if (arg === "--entry") options.entry = value;
      if (arg === "--out") options.out = value;
      index += 1;
      continue;
    }
    return { options, error: `Unknown option: ${arg}` };
  }
  if ((options.install && options.framework !== "void") || (options.adapter && !options.install))
    return { options, error: "--install requires --framework void; --adapter also requires --install." };
  if (options.entry && options.framework !== "hono") {
    return { options, error: "--entry requires --framework hono." };
  }
  if (options.framework && options.out) {
    return { options, error: "Framework init uses virtual modules; --out is only supported by generic init." };
  }
  return { options };
}

const GENERATED_DIR = ".hono-decks";

async function writeInitialFiles(input: { cwd: string; configFile: string; out: string }): Promise<string[]> {
  for (const path of [input.configFile, input.out]) {
    if (existsSync(join(input.cwd, path))) throw new Error(`Refusing to overwrite existing file: ${path}`);
  }
  const packagePath = join(input.cwd, "package.json");
  const manifest = existsSync(packagePath)
    ? JSON.parse(await readFile(packagePath, "utf8"))
    : { private: true, type: "module" };
  const cacheImport = "./" + GENERATED_DIR + "/decks.ts";
  const existingImport = manifest.imports?.["#decks"];
  if (existingImport !== undefined && existingImport !== cacheImport) {
    throw new Error("Refusing to overwrite existing package.json import: #decks");
  }
  const existingConfig = manifest["hono-decks"]?.configFile;
  if (existingConfig !== undefined && existingConfig !== input.configFile) {
    throw new Error("Refusing to overwrite existing package.json hono-decks.configFile");
  }
  manifest["hono-decks"] = { ...manifest["hono-decks"], configFile: input.configFile };
  manifest.imports = { ...manifest.imports, "#decks": cacheImport };
  manifest.scripts = { ...manifest.scripts };
  for (const name of ["dev", "build", "typecheck", "test", "deploy"]) {
    const command = manifest.scripts[name];
    if (typeof command === "string" && !command.includes("hono-decks compile")) {
      manifest.scripts[name] = "hono-decks compile && " + command;
    }
  }
  const files = [
    { path: input.configFile, content: emitDecksConfig() },
    { path: input.out, content: emitDecksFacade("#decks") },
  ];
  if (!existsSync(join(input.cwd, "decks"))) files.push({ path: "decks/welcome/deck.mdx", content: SAMPLE_DECK });
  for (const file of files) {
    await mkdir(join(input.cwd, dirname(file.path)), { recursive: true });
    await writeFile(join(input.cwd, file.path), file.content, "utf8");
  }
  await writeFile(packagePath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  const created = [...files.map((file) => file.path), "package.json"];
  if (await ignoreGeneratedDirectory(input.cwd)) created.push(".gitignore");
  return created;
}

/** Generated modules are rebuilt by every dev/build command, so keep them out of version control. */
async function ignoreGeneratedDirectory(cwd: string): Promise<boolean> {
  const path = join(cwd, ".gitignore");
  const current = existsSync(path) ? await readFile(path, "utf8") : "";
  const entry = `/${GENERATED_DIR}/`;
  if (current.split(/\r?\n/).some((line) => line.trim() === entry || line.trim() === `${GENERATED_DIR}/`)) return false;
  await writeFile(path, `${current}${current && !current.endsWith("\n") ? "\n" : ""}${entry}\n`, "utf8");
  return true;
}

function emitDecksConfig(): string {
  return `import { defineDecksConfig } from "hono-decks";

// Build-only settings read by \`hono-decks compile\`. Runtime options belong in the app-owned decks module.
export default defineDecksConfig({
  mountPath: "/decks",
  build: {
    root: "decks",
    outDir: "${GENERATED_DIR}",
  },
});
`;
}

function emitDecksFacade(generated: string): string {
  return `import { createDecks } from ${JSON.stringify(generated)};

// Runtime options (viewer, presenter, export, source, ...) go here.
export const decks = createDecks();
`;
}

const SAMPLE_DECK = `---
title: Welcome
---

# Welcome

Edit decks/welcome/deck.mdx to write your slides.

---

# Next slide

Separate slides with a line containing only three dashes.
`;

function normalizeOutputFile(path: string): string {
  const normalized = normalizePath(path).replace(/\/$/, "");
  const segments = normalized.split("/");
  if (!normalized || normalized.startsWith("/") || /^[A-Za-z]:\//.test(normalized) || segments.includes("..")) {
    throw new Error("File must be a relative path inside the current working directory");
  }
  return normalized;
}
