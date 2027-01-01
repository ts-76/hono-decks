import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const read = (path) => readFileSync(path, "utf8");
const dependencies = (path) => JSON.parse(read(path)).dependencies;
const preview = dependencies("preview/package.json");
const example = dependencies("../examples/void/package.json");
const stable = JSON.parse(read("../packages/decks/package.json"));
const channel = "https://github.com/ts-76/hono-decks/blob/";
const examples = new Map();
const experiments = new Map();

function snippets(source, text, target) {
  const blocks = [...text.matchAll(/^(~~~|```)(tsx?)\n([\s\S]*?)^\1$/gm)];
  assert.ok(blocks.length, source);
  for (const block of blocks) {
    const line = text.slice(0, block.index).split("\n").length;
    const code = block[3];
    // The route map is shown as the destructured result of decks.paths().
    const snippet = code.startsWith("{\n") ? "const " + code + '= decks.paths("welcome");' : code;
    target.set(source + "-" + line + "." + block[2], snippet + "\nexport {};\n");
  }
}

for (const lang of ["en", "ja"]) {
  const suffix = lang === "ja" ? ".ja.md" : ".md";
  const guide = (name) => read("app/content/" + (lang === "ja" ? "ja/" : "") + "docs/" + name + ".mdx");
  const versions = guide("preview");
  const packaged = read("preview/node_modules/hono-decks/README" + suffix);
  const hook = packaged.split(/^(?:```|~~~)tsx$/m)[1]?.split(/^(?:```|~~~)$/m)[0];
  assert.ok(hook?.includes("useDeck("), lang + " preview README example");
  experiments.set(lang + "-published.tsx", hook);
  for (const version of [...Object.values(preview), ...stable.peerDependencies.hono.split(" || ")]) {
    assert.ok(versions.includes(version), lang + " preview guide is missing " + version);
  }
  for (const branch of ["main", "next"]) {
    assert.ok(versions.includes(channel + branch + "/packages/decks/README" + suffix), lang + " " + branch);
  }
  for (const dir of ["", "packages/decks/"]) {
    const path = dir + "README" + suffix;
    const text = read("../" + path);
    assert.ok(text.includes(channel + "main/" + dir + (lang === "ja" ? "README.md" : "README.ja.md")), path);
    for (const target of ["README.md", "README.ja.md"]) {
      assert.ok(text.includes(channel + "next/" + dir + target), path + " preview switch");
    }
    assert.ok(text.includes("https://hono-decks.com/docs/preview?lang=" + lang), path);
    if (!dir)
      assert.ok(
        text.split("\n").some((line) => line.includes("examples/void") && line.includes(example["hono-decks"])),
        path,
      );
    snippets(path.replaceAll("/", "-"), text, examples);
  }
  const api = guide("api");
  const entries = [...api.matchAll(/<APIReference name=\{"([^"]+)"\}[^>]*?importFrom=\{"([^"]+)"\}/g)];
  assert.ok(entries.length && entries.length === api.split("<APIReference ").length - 1);
  examples.set(
    lang + "-api.ts",
    entries.map(([, name, entry]) => `import type { ${name} } from "${entry}";`).join("\n"),
  );
  const section = api.split('<section id={"use-deck"}>')[1].split("</section>")[0];
  const names = [...section.matchAll(/`(\w+)(?:\(\w*\))?`/g)].map((m) => m[1]).filter((name) => name !== "useDeck");
  experiments.set(
    lang + "-api.ts",
    `import { useDeck } from "hono-decks/client";
    const documented: Record<keyof ReturnType<typeof useDeck>, true> = { ${names.map((name) => name + ":true").join(",")} };`,
  );
  snippets(lang + "-signals", guide("signals"), experiments);
}

// Supply the surrounding app variables used by README fragments. #decks and
// the Vite virtual module expose the same generated createDecks signature.
const context = `/// <reference types="hono-decks/vite-env" />
declare module "#decks" { export { createDecks } from "virtual:hono-decks"; }
declare const createDecks: typeof import("virtual:hono-decks").createDecks;
declare const defineDecksConfig: typeof import("hono-decks").defineDecksConfig;
declare const decks: import("hono-decks").ConfiguredDecks;
declare const Hono: typeof import("hono").Hono;
declare const app: import("hono").Hono;
declare const manifest: Parameters<typeof import("hono-decks/advanced").manifestDeckSource>[0];
declare function renderDetails(input: unknown): string;
type AppEnv = { Bindings: { DECK_ASSETS: R2Bucket } };
`;

function typecheck(cwd, files) {
  const dir = mkdtempSync(join(cwd, ".docs-check-"));
  try {
    for (const [file, code] of files) writeFileSync(join(dir, file), code);
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        extends: "../tsconfig.json",
        include: ["*.ts", "*.tsx"],
        exclude: [],
      }),
    );
    execFileSync(process.execPath, [resolve("node_modules/typescript/bin/tsc"), "-p", dir, "--noEmit"], {
      stdio: "inherit",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

examples.set("context.d.ts", context);
examples.set("decks.ts", "export const decks = createDecks();");
for (const [name, code] of examples) {
  examples.set(name, code.replace(/from "(?:\.\.\/|\.\.\/src\/)decks"/g, 'from "./decks"'));
}
typecheck(".", examples);
typecheck("preview", experiments);
console.log("Verified both README pairs, release links and versions, API imports and Signals examples.");
