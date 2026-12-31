import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { analyzeCommits } from "@semantic-release/commit-analyzer";
import { describe, expect, it } from "vite-plus/test";

type ReleaseConfig = {
  plugins: Array<string | [string, { preset: string; releaseRules: Array<Record<string, string | boolean>> }]>;
};

const packageRoot = join(import.meta.dirname, "..");
const distRoot = join(packageRoot, "dist");
const repositoryRoot = join(packageRoot, "..", "..");
const releaseConfig = (await import(new URL("../../../release.config.mjs", import.meta.url).href))
  .default as ReleaseConfig;
const commitAnalyzerPlugin = releaseConfig.plugins.find(
  (plugin): plugin is [string, { preset: string; releaseRules: Array<Record<string, string | boolean>> }] =>
    Array.isArray(plugin) && plugin[0] === "@semantic-release/commit-analyzer",
);

if (!commitAnalyzerPlugin) {
  throw new Error("The semantic-release commit analyzer is not configured");
}

const commitAnalyzerConfig = commitAnalyzerPlugin[1];

async function analyzeReleaseType(message: string): Promise<string | null> {
  return analyzeCommits(commitAnalyzerConfig, {
    commits: [{ message }],
    logger: { log() {} },
  });
}

async function readGeneratedModuleGraph(entry: string): Promise<string> {
  const pending = [join(distRoot, entry)];
  const visited = new Set<string>();
  const modules: string[] = [];

  while (pending.length > 0) {
    const modulePath = pending.pop();
    if (!modulePath || visited.has(modulePath)) {
      continue;
    }

    visited.add(modulePath);
    const source = await readFile(modulePath, "utf8");
    modules.push(source);

    for (const match of source.matchAll(/(?:from\s+|import\s*)["'](\.\/[^"']+\.js)["']/g)) {
      pending.push(resolve(dirname(modulePath), match[1]));
    }
  }

  return modules.join("\n");
}

describe("package build metadata", () => {
  it("publishes built ESM exports and a built CLI bin", async () => {
    const packageJson = JSON.parse(await readFile(join(packageRoot, "package.json"), "utf8")) as {
      name: string;
      private?: boolean;
      exports: Record<string, unknown>;
      bin: Record<string, string>;
      files: string[];
      scripts: Record<string, string>;
      repository: { type: string; url: string; directory: string };
      homepage: string;
      bugs: { url: string };
      author: string;
      publishConfig: { access: string };
      peerDependencies: Record<string, string>;
      peerDependenciesMeta: Record<string, { optional?: boolean }>;
    };

    expect(packageJson.name).toBe("hono-decks");
    expect(packageJson.private).toBeUndefined();
    expect(packageJson.exports).toEqual({
      "./adapters/hono-markdown": {
        types: "./dist/adapters/hono-markdown.d.ts",
        import: "./dist/adapters/hono-markdown.js",
      },
      ".": {
        types: "./dist/mod.d.ts",
        import: "./dist/mod.js",
      },
      "./advanced": {
        types: "./dist/advanced.d.ts",
        import: "./dist/advanced.js",
      },
      "./cli": {
        types: "./dist/cli.d.ts",
        import: "./dist/cli.js",
      },
      "./client": {
        types: "./dist/client.d.ts",
        import: "./dist/client.js",
      },
      "./remote": { types: "./dist/remote.d.ts", import: "./dist/remote.js" },
      "./node": {
        types: "./dist/node.d.ts",
        import: "./dist/node.js",
      },
      "./vite": {
        types: "./dist/vite.d.ts",
        import: "./dist/vite.js",
      },
      "./honox": { types: "./dist/honox.d.ts", import: "./dist/honox.js" },
      "./vite-env": { types: "./vite-env.d.ts" },
    });
    expect(packageJson.bin).toEqual({ "hono-decks": "bin/hono-decks.js" });
    expect(packageJson.files).toEqual(expect.arrayContaining(["bin", "dist", "README.md", "README.ja.md"]));
    expect(packageJson.scripts.build).toBe("node build-browser.mjs && tsdown");
    expect(packageJson.scripts.prepack).toBe("pnpm run build");
    // Typecheck and unit tests run against src; only the dist suite builds first.
    expect(packageJson.scripts.typecheck).not.toContain("pnpm run build");
    expect(packageJson.scripts.test).not.toContain("pnpm run build");
    expect(packageJson.scripts["test:dist"]).toContain("pnpm run build");
    const shim = await readFile(join(packageRoot, "bin", "hono-decks.js"), "utf8");
    expect(shim.startsWith("#!/usr/bin/env node\n")).toBe(true);
    expect(shim).toContain('import("../dist/bin.js")');
    expect(packageJson.repository).toEqual({
      type: "git",
      url: "git+https://github.com/ts-76/hono-decks.git",
      directory: "packages/decks",
    });
    expect(packageJson.homepage).toBe("https://github.com/ts-76/hono-decks#readme");
    expect(packageJson.bugs.url).toBe("https://github.com/ts-76/hono-decks/issues");
    expect(packageJson.author).toBe("ts-76");
    expect(packageJson.publishConfig.access).toBe("public");
    expect(packageJson.peerDependencies.hono).toBe("^4.13.16 || ^5.0.2");
    expect(packageJson.peerDependencies.vite).toContain("^8.0.0");
    expect(packageJson.peerDependenciesMeta.vite?.optional).toBe(true);
  });

  it("builds the CLI bin with a Node shebang", async () => {
    const bin = await readFile(join(packageRoot, "dist", "bin.js"), "utf8");

    expect(bin.startsWith("#!/usr/bin/env node\n")).toBe(true);
    expect(bin).toContain("runHonoDecksCli");
  });

  it("keeps the standard entry runtime-safe and compiler APIs in the Node entry", async () => {
    const runtime = await readGeneratedModuleGraph("mod.js");
    const advanced = await readGeneratedModuleGraph("advanced.js");
    const node = await readGeneratedModuleGraph("node.js");
    const vite = await readGeneratedModuleGraph("vite.js");

    expect(runtime).not.toMatch(/from "(?:@mdx-js\/mdx|esbuild|pele|remark-mdx|remark-parse|shiki|unified)"/);
    expect(runtime).not.toContain("node_modules/unified/");
    expect(runtime).not.toContain("node_modules/remark-parse/");
    expect(runtime).not.toContain("node_modules/acorn-jsx/");
    expect(node).toContain('from "unified"');
    expect(node).toContain('from "remark-parse"');
    expect(node).toContain("function compileMarkdown");
    expect(advanced).not.toMatch(
      /from "(?:@mdx-js\/mdx|esbuild|pele|remark-mdx|remark-parse|shiki|unified|node:[a-z/]+)"/,
    );
    expect(advanced).not.toContain("function loadDecksConfig");
    expect(runtime).not.toContain("function decksRouter");
    expect(advanced).toContain("function decksRouter");
    expect(vite).toContain("function honoDecks");
  });

  it("keeps the deliberate public runtime type surface in generated declarations", async () => {
    const runtimeTypes = await readFile(join(packageRoot, "dist", "mod.d.ts"), "utf8");
    const nodeTypes = await readFile(join(packageRoot, "dist", "node.d.ts"), "utf8");

    for (const name of [
      "CompileWarning",
      "CompiledSlide",
      "ComponentPlaceholder",
      "DeckFrontmatter",
      "DeckIndexRenderInput",
      "DeckRouteSurfaceInput",
      "DeckViewerDefaultControlItem",
      "DeckViewerLinkControlItem",
      "DeckViewerRenderControlItem",
      "DeckViewerOpenGraphInput",
      "DeckViewerOpenGraphOptions",
      "SlideFrontmatter",
    ]) {
      expect(runtimeTypes, name).toContain(name);
    }
    expect(runtimeTypes).toContain("SLIDE_TRANSITIONS");
    expect(nodeTypes).toContain("compileMarkdown");
    expect(nodeTypes).not.toContain("deckMiddleware");
  });

  it("ships self-contained English and Japanese documentation", async () => {
    const readme = await readFile(join(packageRoot, "README.md"), "utf8");
    const japaneseReadme = await readFile(join(packageRoot, "README.ja.md"), "utf8");

    expect(readme.length).toBeGreaterThan(5_000);
    expect(japaneseReadme.length).toBeGreaterThan(5_000);
    expect(readme).toContain("packages/decks/README.ja.md");
    expect(japaneseReadme).toContain("packages/decks/README.md");
    expect(readme).toContain("createDeckViewerEmbed()");
    expect(readme).toContain("embed multiple decks into the same document");
    expect(readme).toContain("When embedding from an external blog");
    expect(readme).toContain("examples/minimal");
    expect(readme).toContain("examples/honox");
    expect(readme).toContain("frame-ancestors");
    expect(readme).toContain('allow="fullscreen"');
    expect(readme).toContain("Iframe navigation does not require CORS");
    expect(readme).toContain("createDecks<AppEnv>");
    expect(readme).not.toContain("createDecks(config)");
    expect(readme).toContain("hono-decks/vite");
    expect(readme).toContain("viewer.render");
    expect(japaneseReadme).toContain("createDeckViewerEmbed()");
    expect(japaneseReadme).toContain("hono-decks/vite");
    expect(japaneseReadme).toContain("同じdocumentへ複数配置");
    expect(japaneseReadme).toContain("iframe navigationにCORSは不要");
    expect(japaneseReadme).not.toContain("root `README.md` を参照");
  });

  it("documents how to preserve breaking-release markers through squash merges", async () => {
    const [readme, japaneseReadme] = await Promise.all([
      readFile(join(repositoryRoot, "README.md"), "utf8"),
      readFile(join(repositoryRoot, "README.ja.md"), "utf8"),
    ]);

    for (const [documentation, markers] of [
      [readme, ["feat!:", "BREAKING CHANGE:", "squash", "final squash commit message", "smoke:package:compat"]],
      [japaneseReadme, ["feat!:", "BREAKING CHANGE:", "squash", "最終的なコミットメッセージ", "smoke:package:compat"]],
    ] as const) {
      for (const marker of markers) {
        expect(documentation, marker).toContain(marker);
      }
    }
  });

  it("checks local browser and PDF coverage separately from deployed Browser Run", async () => {
    const ci = await readFile(join(repositoryRoot, ".github/workflows/ci.yml"), "utf8");
    expect(ci).toContain("node scripts/verify-vite-init.mjs");
    expect(ci).toContain("vp run smoke:viewport");
    expect(ci).toContain("vp run smoke:pdf");
    expect(ci).not.toContain("HONO_DECKS_BROWSER_RUN_TOKEN");
    const [readme, japaneseReadme] = await Promise.all([
      readFile(join(repositoryRoot, "README.md"), "utf8"),
      readFile(join(repositoryRoot, "README.ja.md"), "utf8"),
    ]);

    for (const [documentation, markers] of [
      [
        readme,
        [
          "PR CI runs the following local browser and PDF checks",
          "vp run smoke:viewport",
          "vp run smoke:pdf",
          "You can also run them locally",
          "does not call `/export.pdf` or Cloudflare Browser Run",
          "smoke:browser-run",
          "protected `browser-run-smoke` environment",
        ],
      ],
      [
        japaneseReadme,
        [
          "PR の CI では次のブラウザーと PDF の検証を実行します",
          "vp run smoke:viewport",
          "vp run smoke:pdf",
          "手元でも同じコマンドを使えます",
          "`/export.pdf`やCloudflare Browser Runは呼びません",
          "smoke:browser-run",
          "protectedな`browser-run-smoke` environment",
        ],
      ],
    ] as const) {
      const releaseFlowStart = documentation.indexOf("## Maintainer release flow");
      expect(releaseFlowStart).toBeGreaterThanOrEqual(0);
      const releaseFlow = documentation.slice(releaseFlowStart);

      for (const marker of markers) {
        expect(releaseFlow, marker).toContain(marker);
      }

      expect(releaseFlow.indexOf("vp run smoke:viewport")).toBeLessThan(releaseFlow.indexOf("vp run smoke:pdf"));
    }
  });

  it("classifies release types from conventional commits", async () => {
    for (const [message, releaseType] of [
      ["feat!: public API", "major"],
      ["feat: new capability", "minor"],
      ["fix: bug", "patch"],
      ["perf: speed", "patch"],
      ["fix(ci): pipeline", null],
      ["chore: docs", null],
      ["feat: body\n\nBREAKING CHANGE: API changed", "major"],
    ] as const) {
      expect(await analyzeReleaseType(message), message).toBe(releaseType);
    }
  });
});
