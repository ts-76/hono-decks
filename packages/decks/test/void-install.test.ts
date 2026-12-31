import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { installVoidDependencies } from "../src/node/install-void";
import { runHonoDecksCli } from "../src/node/cli";
import { initializeVite } from "../src/node/init-vite";

async function fixture(packageManager?: string) {
  const cwd = await mkdtemp(join(tmpdir(), "void-install-"));
  await writeFile(
    join(cwd, "package.json"),
    JSON.stringify({
      type: "module",
      packageManager,
      dependencies: { "hono-decks": "file:local.tgz" },
      scripts: { dev: "vite", build: "vite build" },
    }),
  );
  await writeFile(join(cwd, "vite.config.ts"), "export default { plugins: [] };");
  for (const name of [
    "void",
    "vite",
    "hono",
    "hono-decks",
    "void-plugin-hono-jsx",
    "yaml",
    "shiki",
    "@shikijs/transformers",
  ])
    await stub(cwd, name, name === "void" ? "1.2.1" : undefined);
  return cwd;
}
async function stub(cwd: string, name: string, version?: string) {
  const dir = join(cwd, "node_modules", name);
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({
      name,
      version,
      type: "module",
      exports:
        name === "@ts-76/hono-markdown"
          ? { "./compiler": "./index.js" }
          : version === "0.14.0" || version === "0.15.1"
            ? { "./markdown": "./index.js" }
            : { ".": "./index.js", "./markdown/compiler": "./index.js" },
    }),
  );
  await writeFile(
    join(dir, "index.js"),
    "export function compileMarkdownModule() {} export function readMarkdownModule() {}",
  );
}

describe("Void dependency installation", () => {
  for (const [declaration, manager, flag] of [
    ["npm@11.0.0", "npm", "--ignore-scripts"],
    ["pnpm@10.0.0", "pnpm", "--ignore-scripts"],
    ["yarn@1.22.0", "yarn", "--ignore-scripts"],
    ["yarn@4.0.0", "yarn", "--mode=skip-build"],
    ["bun@1.3.0", "bun", "--ignore-scripts"],
  ]) {
    it(`installs only missing peers with ${declaration}`, async () => {
      const cwd = await fixture(declaration);
      try {
        await rm(join(cwd, "node_modules/yaml"), { recursive: true, force: true });
        const calls: unknown[] = [];
        await installVoidDependencies(cwd, {
          run: async (command, args, path) => {
            calls.push([command, args, path]);
            expect(command).toBe(manager);
            expect(args).toContain(flag);
            expect(args.at(-1)).toBe("yaml@^2.9.1");
            expect(args).not.toContain("hono@^4.13.16");
            await stub(cwd, "yaml");
          },
        });
        expect(calls).toHaveLength(1);
        await installVoidDependencies(cwd, {
          run: async () => {
            throw new Error("must not reinstall");
          },
        });
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    });
  }

  it("selects the published adapter range when it is missing", async () => {
    const cwd = await fixture("npm@11.0.0");
    try {
      await rm(join(cwd, "node_modules/void-plugin-hono-jsx"), { recursive: true, force: true });
      await installVoidDependencies(cwd, {
        run: async (_command, args) => {
          expect(args).toContain("void-plugin-hono-jsx@^0.9.1");
          await stub(cwd, "void-plugin-hono-jsx");
        },
      });
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("selects Hono 5 and compatible Markdown packages for a new Void 1.21 install", async () => {
    const cwd = await fixture();
    try {
      await stub(cwd, "void", "1.21.1");
      // Block fallback to the workspace's Hono when the test runner sets NODE_PATH.
      await writeFile(join(cwd, "node_modules/hono/package.json"), JSON.stringify({ name: "hono", exports: {} }));
      await rm(join(cwd, "node_modules/void-plugin-hono-jsx"), { recursive: true });
      await installVoidDependencies(cwd, {
        run: async (_, args) => {
          expect(args).toContain("hono@^5.0.3");
          expect(args).toContain("void-plugin-hono-jsx@^0.15.1");
          expect(args).toContain("@ts-76/hono-markdown@^0.3.1");
          await stub(cwd, "hono", "5.0.3");
          await stub(cwd, "void-plugin-hono-jsx", "0.15.1");
          await stub(cwd, "@ts-76/hono-markdown", "0.3.1");
        },
      });
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("keeps existing Hono 5 and compatible Markdown packages on Void 1.21", async () => {
    const cwd = await fixture();
    try {
      await stub(cwd, "void", "1.21.1");
      await stub(cwd, "hono", "5.0.3");
      await stub(cwd, "void-plugin-hono-jsx", "0.15.1");
      await stub(cwd, "@ts-76/hono-markdown", "0.3.1");
      await installVoidDependencies(cwd, {
        run: async () => {
          throw new Error("must not reinstall");
        },
      });
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  for (const [name, version] of [
    ["hono", "4.13.28"],
    ["hono", "5.0.2"],
    ["void-plugin-hono-jsx", "0.14.0"],
    ["@ts-76/hono-markdown", "0.3.0"],
  ] as const) {
    it(`rejects ${name}@${version} on Void 1.21 before installation`, async () => {
      const cwd = await fixture();
      try {
        await stub(cwd, "void", "1.21.1");
        await stub(cwd, name, version);
        await expect(
          installVoidDependencies(cwd, {
            run: async () => {
              throw new Error("must not install");
            },
          }),
        ).rejects.toThrow(`Installed ${name}@${version} is incompatible`);
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    });
  }

  it("installs the shared compiler and modern adapter on Void 1.21", async () => {
    const cwd = await fixture();
    try {
      await stub(cwd, "void", "1.21.1");
      await expect(
        installVoidDependencies(cwd, {
          run: async () => {
            throw new Error("unexpected change");
          },
        }),
      ).rejects.toThrow("Update void-plugin-hono-jsx");
      await installVoidDependencies(cwd, {
        adapter: "0.15.1",
        run: async (_, args) => {
          expect(args).toContain("@ts-76/hono-markdown@^0.3.1");
          expect(args).toContain("void-plugin-hono-jsx@0.15.1");
          await stub(cwd, "void-plugin-hono-jsx", "0.15.1");
          await stub(cwd, "@ts-76/hono-markdown", "0.3.1");
        },
      });
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  for (const version of ["1.1.11", "1.2.1"]) {
    it(`preserves the installed Void ${version} host and app scripts`, async () => {
      const cwd = await fixture();
      try {
        const file = join(cwd, "node_modules/void/package.json");
        await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), version }));
        if (version === "1.1.11") {
          await stub(cwd, "markdown-exit");
          await stub(cwd, "markdown-it-container");
        }
        const before = await readFile(join(cwd, "package.json"), "utf8");
        await installVoidDependencies(cwd, {
          run: async () => {
            throw new Error("must not reinstall");
          },
        });
        expect(await readFile(join(cwd, "package.json"), "utf8")).toBe(before);
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    });
  }

  it("selects the legacy adapter when an existing Void 1.1 host has no adapter", async () => {
    const cwd = await fixture();
    try {
      const file = join(cwd, "node_modules/void/package.json");
      await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), version: "1.1.11" }));
      await rm(join(cwd, "node_modules/void-plugin-hono-jsx"), { recursive: true, force: true });
      await installVoidDependencies(cwd, {
        run: async (_command, args) => {
          expect(args).toContain("void-plugin-hono-jsx@^0.6.0");
          expect(args).toContain("markdown-exit@^1.3.0");
          expect(args).toContain("markdown-it-container@^4.0.0");
          await stub(cwd, "markdown-exit");
          await stub(cwd, "markdown-it-container");
          await stub(cwd, "void-plugin-hono-jsx");
        },
      });
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  for (const version of ["1.1.10", "1.2.0", "1.3.0", "1.21.0", "1.22.0", "2.0.0", "1.2.1-beta.1"]) {
    it(`rejects unverified Void ${version} before package changes`, async () => {
      const cwd = await fixture();
      try {
        const file = join(cwd, "node_modules/void/package.json");
        await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), version }));
        const before = await readFile(join(cwd, "package.json"), "utf8");
        await expect(
          installVoidDependencies(cwd, {
            run: async () => {
              throw new Error("must not install");
            },
          }),
        ).rejects.toThrow("incompatible");
        expect(await readFile(join(cwd, "package.json"), "utf8")).toBe(before);
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    });
  }

  it("detects lockfiles and rejects ambiguous or unsupported managers before installing", async () => {
    const cwd = await fixture();
    try {
      await writeFile(join(cwd, "pnpm-lock.yaml"), "");
      await installVoidDependencies(cwd, {
        adapter: "adapter.tgz",
        run: async (command, args) => {
          expect(command).toBe("pnpm");
          expect(args.at(-1)).toBe("adapter.tgz");
        },
      });
      await writeFile(join(cwd, "yarn.lock"), "");
      await expect(installVoidDependencies(cwd)).rejects.toThrow("Multiple package-manager");
      await writeFile(join(cwd, "package.json"), JSON.stringify({ packageManager: "unknown@1" }));
      await expect(installVoidDependencies(cwd)).rejects.toThrow("Unsupported packageManager");
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("rejects incompatible installed peers and invalid adapter flags before package changes", async () => {
    const cwd = await fixture();
    try {
      await expect(installVoidDependencies(cwd, { adapter: "--global" })).rejects.toThrow("package specifier");
      const path = join(cwd, "node_modules/hono/package.json");
      const pkg = JSON.parse(await readFile(path, "utf8"));
      await writeFile(path, JSON.stringify({ ...pkg, version: "3.0.0" }));
      await expect(
        installVoidDependencies(cwd, {
          run: async () => {
            throw new Error("must not install");
          },
        }),
      ).rejects.toThrow("incompatible");
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("rejects unsupported CLI flag combinations and missing compiler APIs", async () => {
    const cwd = await fixture();
    try {
      for (const flags of [
        ["--install"],
        ["--framework", "hono", "--install"],
        ["--framework", "void", "--adapter", "next"],
      ]) {
        expect((await runHonoDecksCli({ cwd, argv: ["init", ...flags] })).exitCode).toBe(1);
      }
      await writeFile(join(cwd, "node_modules/void-plugin-hono-jsx/index.js"), "export {};");
      await expect(installVoidDependencies(cwd)).rejects.toThrow("module compiler API");
      expect(await readFile(join(cwd, "hono-decks.config.ts"), "utf8").catch(() => null)).toBe(null);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("preflights conflicts before installation and leaves integration files absent on install failure", async () => {
    const cwd = await fixture();
    try {
      const config = await readFile(join(cwd, "vite.config.ts"), "utf8");
      await mkdir(join(cwd, "src"));
      await writeFile(join(cwd, "src/decks.ts"), "owned");
      let called = false;
      await expect(
        initializeVite(cwd, "void", undefined, undefined, {
          run: async () => {
            called = true;
          },
        }),
      ).rejects.toThrow("Refusing to overwrite");
      expect(called).toBe(false);
      await rm(join(cwd, "src/decks.ts"), { force: true });
      await expect(
        initializeVite(cwd, "void", undefined, undefined, {
          adapter: "adapter.tgz",
          run: async () => {
            throw new Error("network failed");
          },
        }),
      ).rejects.toThrow("network failed");
      expect(await readFile(join(cwd, "hono-decks.config.ts"), "utf8").catch(() => null)).toBe(null);
      expect(await readFile(join(cwd, "vite.config.ts"), "utf8")).toBe(config);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });
});
