import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { runHonoDecksCli } from "../src/node/cli";

describe("hono-decks CLI", () => {
  it("compiles local decks into generated router and slide modules", async () => {
    const cwd = await createFixture();
    const stdout: string[] = [];

    try {
      const result = await runHonoDecksCli({
        argv: ["compile"],
        cwd,
        stdout: (line) => stdout.push(line),
      });

      expect(result.exitCode).toBe(0);
      expect(stdout.join("\n")).toContain("Compiled 2 decks");

      const output = await readFile(join(cwd, "src", "generated", "decks.ts"), "utf8");
      expect(output).toMatch(/import \{ configureDecks(, withClientComponentIds)? \} from "hono-decks\/advanced";/);
      expect(output).not.toContain("hono-decks/runtime");
      expect(output).toContain('import { decksClientEntry } from "./client-entry";');
      expect(output).toContain("export const compiledDecks: CompiledDeck[] = [");
      expect(output).toContain("export function createDecks");
      expect(output).toContain("clientBundle: decksClientEntry");
      expect(output).not.toContain("@ts-nocheck");
      expect(output).toContain('slug: "intro"');
      expect(output).toContain('"publicPath": "/slides/intro/assets/hero.png"');
      expect(output).toContain('import Slide_1_0 from "./decks/intro/slide-0";');

      const slideOutput = await readFile(join(cwd, "src", "generated", "decks", "intro", "slide-0.js"), "utf8");
      expect(slideOutput).toContain('from "hono/jsx/jsx-runtime"');
      expect(slideOutput).not.toContain("@ts-nocheck");
      const slideTypes = await readFile(join(cwd, "src", "generated", "decks", "intro", "slide-0.d.ts"), "utf8");
      expect(slideTypes).toContain('declare const render: NonNullable<CompiledSlide["render"]>;');
      expect(slideTypes).toContain("export default render;");

      const clientOutput = await readFile(join(cwd, "src", "generated", "client-entry.ts"), "utf8");
      expect(clientOutput).toBe('export const decksClientEntry = "";\n');
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("imports deck-local components without rewriting MDX component names", async () => {
    const cwd = await createFixture();
    const stdout: string[] = [];

    try {
      await mkdir(join(cwd, "decks", "intro", "components"), { recursive: true });
      await writeFile(
        join(cwd, "decks", "intro", "components", "index.tsx"),
        `export function Badge() {
  return <p>Intro badge</p>;
}
`,
        "utf8",
      );
      await writeFile(
        join(cwd, "decks", "intro", "deck.mdx"),
        `# Intro

<Badge label="Intro" />`,
        "utf8",
      );

      const result = await runHonoDecksCli({
        argv: ["compile"],
        cwd,
        stdout: (line) => stdout.push(line),
      });

      expect(result.exitCode).toBe(0);
      expect(stdout.join("\n")).toContain("Compiled 2 decks");

      const routerOutput = await readFile(join(cwd, "src", "generated", "decks.ts"), "utf8");
      expect(routerOutput).toContain('import { configureDecks, withClientComponentIds } from "hono-decks/advanced";');
      expect(routerOutput).toContain('import type { CompiledDeck, ConfiguredDecks, DecksOptions } from "hono-decks";');
      expect(routerOutput).toContain('import * as Components_1 from "../../decks/intro/components";');
      expect(routerOutput).toContain("componentRegistry: withClientComponentIds(Components_1, {})");
      expect(routerOutput).toContain("export function createDecks");

      const slideOutput = await readFile(join(cwd, "src", "generated", "decks", "intro", "slide-0.js"), "utf8");
      expect(slideOutput).toContain("{Badge} = _components");
      expect(slideOutput).toContain("_jsx(Badge");
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("uses an OGP cache file during compile", async () => {
    const cwd = await createFixture();

    try {
      await writeFile(
        join(cwd, "decks", "intro", "deck.mdx"),
        `# Intro

@[card](https://hono.dev/docs/)`,
        "utf8",
      );
      await writeFile(
        join(cwd, "decks", "ogp-cache.json"),
        JSON.stringify({
          "https://hono.dev/docs/": {
            title: "Cached Hono Docs",
            description: "Cached docs description.",
          },
        }),
        "utf8",
      );

      const result = await runHonoDecksCli({
        argv: ["compile"],
        cwd,
      });

      expect(result.exitCode).toBe(0);
      const slideOutput = await readFile(join(cwd, "src", "generated", "decks", "intro", "slide-0.js"), "utf8");
      expect(slideOutput).toContain('title: "Cached Hono Docs"');
      expect(slideOutput).toContain('description: "Cached docs description."');
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("prints compile warnings with their deck and slide without failing", async () => {
    const cwd = await createFixture();
    const stderr: string[] = [];

    try {
      await writeFile(
        join(cwd, "decks", "intro", "deck.mdx"),
        `---
title: Intro
transiton: fade
---

# Intro

![Logo](https://cdn.example.com/logo.png)

---
layuot: two-cols
---

## Next`,
        "utf8",
      );
      const result = await runHonoDecksCli({ argv: ["compile"], cwd, stderr: (line) => stderr.push(line) });

      expect(result.exitCode).toBe(0);
      expect(stderr).toEqual([
        'warning: decks/intro/deck.mdx: Unknown deck frontmatter key "transiton" is preserved in meta. Did you mean "transition"? [unknown-frontmatter-key]',
        'warning: decks/intro/deck.mdx (slide 2): Unknown slide frontmatter key "layuot" is preserved in meta. Did you mean "layout"? [unknown-frontmatter-key]',
      ]);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("reports usage errors without writing files", async () => {
    const cwd = await createFixture();
    const stderr: string[] = [];

    try {
      const result = await runHonoDecksCli({
        argv: ["compile", "--root", "decks"],
        cwd,
        stderr: (line) => stderr.push(line),
      });

      expect(result.exitCode).toBe(1);
      expect(stderr.join("\n")).toContain("Unknown option: --root");
      await expect(readFile(join(cwd, "src", "generated", "hono-decks-manifest.ts"), "utf8")).rejects.toThrow();
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("initializes an app-owned decks facade without overwriting existing files", async () => {
    const cwd = await createEmptyFixture();
    const stdout: string[] = [];
    const stderr: string[] = [];

    try {
      const result = await runHonoDecksCli({
        argv: ["init", "--out", "src/decks.ts"],
        cwd,
        stdout: (line) => stdout.push(line),
        stderr: (line) => stderr.push(line),
      });

      expect(result.exitCode).toBe(0);
      expect(stdout.join("\n")).toContain(
        "Created decks/config.ts, src/decks.ts, decks/welcome/deck.mdx, package.json, .gitignore.",
      );

      const facade = await readFile(join(cwd, "src", "decks.ts"), "utf8");
      expect(facade).not.toContain("hono-decks.config");
      expect(facade).toContain('import { createDecks } from "#decks";');
      expect(facade).toContain("export const decks = createDecks();");
      const config = await readFile(join(cwd, "decks/config.ts"), "utf8");
      expect(config).toContain('mountPath: "/decks"');
      expect(config).toContain('outDir: ".hono-decks"');
      expect(await readFile(join(cwd, ".gitignore"), "utf8")).toBe("/.hono-decks/\n");
      expect(await readFile(join(cwd, "decks", "welcome", "deck.mdx"), "utf8")).toContain("# Welcome");

      const compiled = await runHonoDecksCli({ argv: ["compile"], cwd });
      expect(compiled.exitCode).toBe(0);

      const second = await runHonoDecksCli({
        argv: ["init", "--out", "src/decks.ts"],
        cwd,
        stdout: (line) => stdout.push(line),
        stderr: (line) => stderr.push(line),
      });

      expect(second.exitCode).toBe(1);
      expect(stderr.join("\n")).toContain("Refusing to overwrite existing file: decks/config.ts");
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("uses a stable facade import regardless of its location and keeps an existing .gitignore entry", async () => {
    const cwd = await createEmptyFixture();

    try {
      await writeFile(join(cwd, ".gitignore"), "node_modules/\n.hono-decks/");
      const result = await runHonoDecksCli({ argv: ["init", "--out", "app/slides.ts"], cwd });

      expect(result.exitCode).toBe(0);
      const facade = await readFile(join(cwd, "app", "slides.ts"), "utf8");
      expect(facade).toContain('import { createDecks } from "#decks";');
      expect(await readFile(join(cwd, ".gitignore"), "utf8")).toBe("node_modules/\n.hono-decks/");
      expect((await runHonoDecksCli({ argv: ["init", "--generated", "x"], cwd })).exitCode).toBe(1);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("preserves package settings and prepares cache before existing app commands", async () => {
    const cwd = await createEmptyFixture();
    try {
      await writeFile(
        join(cwd, "package.json"),
        JSON.stringify({
          name: "consumer",
          scripts: { dev: "cf dev", build: "cf build", test: "vp test run", deploy: "cf deploy" },
          imports: { "#other": "./other.ts" },
        }),
      );
      expect((await runHonoDecksCli({ argv: ["init"], cwd })).exitCode).toBe(0);
      const manifest = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
      expect(manifest.name).toBe("consumer");
      expect(manifest.imports).toEqual({ "#other": "./other.ts", "#decks": "./.hono-decks/decks.ts" });
      expect(manifest.scripts.dev).toBe("hono-decks compile && cf dev");
      expect(manifest.scripts.build).toBe("hono-decks compile && cf build");
      expect(manifest.scripts.deploy).toBe("hono-decks compile && cf deploy");
      expect(await readFile(join(cwd, "decks/index.ts"), "utf8")).toContain('from "#decks"');
      expect((await runHonoDecksCli({ argv: ["compile"], cwd })).exitCode).toBe(0);
      await rm(join(cwd, ".hono-decks"), { recursive: true, force: true });
      expect((await runHonoDecksCli({ argv: ["compile"], cwd })).exitCode).toBe(0);
      expect(await readFile(join(cwd, ".hono-decks/decks.ts"), "utf8")).toContain("createDecks");
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("remembers a custom config path for automatic commands without shell interpolation", async () => {
    const cwd = await createEmptyFixture();
    try {
      const configFile = "settings/decks config.ts";
      expect((await runHonoDecksCli({ argv: ["init", "--config", configFile], cwd })).exitCode).toBe(0);
      expect((await runHonoDecksCli({ argv: ["compile"], cwd })).exitCode).toBe(0);
      expect(await readFile(join(cwd, ".hono-decks/decks.ts"), "utf8")).toContain("createDecks");
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it.each(["./owned.ts", null])(
    "refuses an import alias collision (%s) before writing app files",
    async (existingImport) => {
      const cwd = await createEmptyFixture();
      try {
        const original = JSON.stringify({ imports: { "#decks": existingImport } });
        await writeFile(join(cwd, "package.json"), original);
        expect((await runHonoDecksCli({ argv: ["init"], cwd, stderr: () => {} })).exitCode).toBe(1);
        expect(await readFile(join(cwd, "package.json"), "utf8")).toBe(original);
        await expect(readFile(join(cwd, "decks/config.ts"), "utf8")).rejects.toThrow();
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    },
  );

  it("reports MDX compile errors with deck file and slide context", async () => {
    const cwd = await createFixture();
    const stderr: string[] = [];

    try {
      await writeFile(
        join(cwd, "decks", "intro", "deck.mdx"),
        `---
title: Intro
---

# Intro

---
title: Broken
---

<Badge`,
        "utf8",
      );

      const result = await runHonoDecksCli({
        argv: ["compile"],
        cwd,
        stderr: (line) => stderr.push(line),
      });

      const error = stderr.join("\n");
      expect(result.exitCode).toBe(1);
      expect(error).toContain("MDX compile failed");
      expect(error).toContain("decks/intro/deck.mdx");
      expect(error).toContain("slide 2");
      await expect(readFile(join(cwd, "src", "generated", "decks.ts"), "utf8")).rejects.toThrow();
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("recompiles deck files in watch mode until aborted", async () => {
    const cwd = await createFixture();
    const stdout: string[] = [];
    const controller = new AbortController();
    const listeners: Array<() => void> = [];

    try {
      const running = runHonoDecksCli({
        argv: ["compile", "--watch"],
        cwd,
        signal: controller.signal,
        stdout: (line) => stdout.push(line),
        watchFileSystem(_path, _options, listener) {
          listeners.push(() => listener("change", "closing.mdx"));
          return { close() {} };
        },
      });
      await waitFor(() => stdout.some((line) => line.startsWith("Watching ")));
      await writeFile(join(cwd, "decks", "closing.mdx"), "# Updated closing", "utf8");
      listeners[0]?.();
      await waitFor(() => stdout.filter((line) => line.startsWith("Compiled ")).length >= 2);
      controller.abort();
      expect((await running).exitCode).toBe(0);
    } finally {
      controller.abort();
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("recompiles when a file shown in a code block changes", async () => {
    const cwd = await createFixture();
    const stdout: string[] = [];
    const stderr: string[] = [];
    const controller = new AbortController();
    const slide = () => readFile(join(cwd, "src", "generated", "decks", "closing", "slide-0.js"), "utf8");
    try {
      await mkdir(join(cwd, "app"));
      await writeFile(join(cwd, "app", "server.ts"), "const version = 1\n", "utf8");
      await writeFile(join(cwd, "decks", "closing.mdx"), '# Code\n\n```ts file="/app/server.ts"\n```', "utf8");
      const running = runHonoDecksCli({
        argv: ["compile", "--watch"],
        cwd,
        signal: controller.signal,
        stdout: (line) => stdout.push(line),
        stderr: (line) => stderr.push(line),
      });
      await waitFor(() => stdout.some((line) => line.startsWith("Watching ")));
      await rm(join(cwd, "app", "server.ts"));
      await waitFor(() => stderr.some((line) => line.includes('Code file "app/server.ts" was not found.')));
      await writeFile(join(cwd, "app", "server.ts"), "const version = 2\n", "utf8");
      await waitFor(() => stdout.filter((line) => line.startsWith("Compiled ")).length >= 2);
      expect(await slide()).toContain("const version = 2");
      controller.abort();
      expect((await running).exitCode).toBe(0);
    } finally {
      controller.abort();
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("prints help", async () => {
    const stdout: string[] = [];

    const result = await runHonoDecksCli({
      argv: ["--help"],
      cwd: "/workspace",
      stdout: (line) => stdout.push(line),
    });

    expect(result.exitCode).toBe(0);
    const help = stdout.join("\n");
    expect(help).toContain("hono-decks compile [--config <file>] [--watch] [--refresh-ogp]");
    expect(help).toContain("hono-decks init --framework <hono|honox|void>");
    for (const option of ["--framework", "--entry", "--install", "--adapter", "--out", "--refresh-ogp"]) {
      expect(help).toContain(option);
    }
    expect(help).toContain("Alias: build.");
  });
});

async function createFixture(): Promise<string> {
  const cwd = await createEmptyFixture();
  await writeFile(
    join(cwd, "hono-decks.config.ts"),
    `export default {
  mountPath: "/slides",
  build: { root: "decks", outDir: "src/generated", ogpCacheFile: "decks/ogp-cache.json" },
};
`,
    "utf8",
  );
  await mkdir(join(cwd, "decks", "intro", "assets"), { recursive: true });
  await writeFile(
    join(cwd, "decks", "intro", "deck.mdx"),
    `---
title: Intro
---

# Intro

![Hero](./assets/hero.png)`,
    "utf8",
  );
  await writeFile(join(cwd, "decks", "intro", "assets", "hero.png"), new Uint8Array([1, 2, 3]));
  await writeFile(
    join(cwd, "decks", "closing.mdx"),
    `---
title: Closing
---

# Closing`,
    "utf8",
  );
  return cwd;
}

async function createEmptyFixture(): Promise<string> {
  return mkdtemp(join(tmpdir(), "hono-decks-cli-"));
}

async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 3_000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error("Timed out waiting for watch output");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
