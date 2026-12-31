import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { checkDecks } from "../src/node/check-decks";
import { runHonoDecksCli } from "../src/node/cli";
import { readComponentExports, readComponentUses } from "../src/node/component-usage";
import { closestName } from "../src/shared/suggest";

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true });
});

async function project(files: Record<string, string>): Promise<string> {
  const cwd = await mkdtemp(join(tmpdir(), "hono-decks-check-"));
  directories.push(cwd);
  const all = {
    "hono-decks.config.ts": 'export default { mountPath: "/decks", build: { root: "decks" } };',
    ...files,
  };
  for (const [path, content] of Object.entries(all)) {
    await mkdir(dirname(join(cwd, path)), { recursive: true });
    await writeFile(join(cwd, path), content, "utf8");
  }
  return cwd;
}

async function check(files: Record<string, string>) {
  return checkDecks({ cwd: await project(files), root: "decks", mountPath: "/decks" });
}

const CLIENT = "export function Counter() { return <button>0</button>; }";

describe("checkDecks", () => {
  it("reports frontmatter typos with the nearest key or value", async () => {
    const result = await check({
      "decks/a/deck.mdx":
        "---\ntransiton: fade\n---\n\n# One\n\n---\nlayuot: center\ntransition: fadee\n---\n\n# Two\n\n---\nauthor: Me\nzzz: 1\n---\n\n# Three",
    });
    expect(result.ok).toBe(true);
    expect(result.diagnostics.map(({ code, slide, hint }) => [code, slide, hint])).toEqual([
      ["unknown-frontmatter-key", undefined, 'Did you mean "transition"?'],
      ["unknown-transition", 2, 'Did you mean "fade"?'],
      ["unknown-frontmatter-key", 2, 'Did you mean "layout"?'],
      ["unknown-frontmatter-key", 3, 'Move "author" to the deck\'s opening frontmatter.'],
      ["unknown-frontmatter-key", 3, undefined],
    ]);
  });

  it("reports missing and unpublished assets but not code samples or links", async () => {
    const result = await check({
      "decks/a/assets/chart.svg": "<svg/>",
      "decks/a/assets/my logo.svg": "<svg/>",
      "decks/a/photo.png": "",
      "decks/a/deck.mdx": [
        "# One",
        "![ok](./assets/chart.svg)",
        "![ok](./assets/my%20logo.svg)",
        "![typo](./assets/chrat.svg)",
        "![outside](./photo.png)",
        "[link](./other)",
        "`![inline](./assets/inline.png)`",
        "```md\n![sample](./assets/sample.png)\n```",
        "---\nlayout: image-left\nimage: ./assets/none.png\n---",
        "# Two",
      ].join("\n\n"),
    });
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "missing-asset", slide: 1, hint: 'Did you mean "chart.svg"?' }),
      expect.objectContaining({ code: "asset-outside-assets", slide: 1, severity: "warning" }),
      expect.objectContaining({ code: "missing-asset", slide: 2 }),
    ]);
  });

  it("explains undefined components and islands that never hydrate", async () => {
    const deck = '# One\n\n<Counter />\n\n---\n\n<Countr />\n\n---\n\n<Hero title="ok" />\n\n```tsx\n<Sample />\n```';
    const plain = await check({
      "decks/a/deck.mdx": deck,
      "decks/a/components/index.tsx": "export function Counter() { return <p>0</p>; }",
      "decks/a/components/client/index.tsx": CLIENT,
    });
    expect(plain.diagnostics.map(({ code, slide }) => [code, slide])).toEqual([
      ["island-not-enabled", 1],
      ["unknown-component", 2],
    ]);
    expect(plain.diagnostics[1]!.hint).toBe("Did you mean <Counter>?");

    const clientOnly = await check({
      "decks/a/deck.mdx": "<Counter />",
      "decks/a/components/client/index.tsx": CLIENT,
    });
    expect(clientOnly.diagnostics[0]!.hint).toContain("{ client: true, component }");

    for (const [server, source] of [
      ["export const Counter = { client: true, component: () => <p>0</p> };", "<Counter />"],
      ["export const Counter = { client: true as const, component: () => <p>0</p> } satisfies object;", "<Counter />"],
      ["export function Counter() { return <p>0</p>; }", "<Counter client />"],
      ['export * from "./shared";', "<Counter />"],
      ["export const Counter = island(() => <p>0</p>);", "<Counter />"],
    ] as const) {
      const result = await check({
        "decks/a/deck.mdx": source,
        "decks/a/components/index.tsx": server,
        "decks/a/components/client/index.tsx": CLIENT,
      });
      expect(result.diagnostics, server).toEqual([]);
    }
  });

  it("accepts deck directives and does not turn analysis limits into errors", async () => {
    const result = await check({
      "decks/a/deck.mdx":
        ':::fire{effect="fade-up" each="item"}\n- One\n:::\n\n<Card fire="scale" at="+1" />\n\n| a |\n| - |\n| b |',
      "decks/a/components/index.tsx": "export function Card() { return <p>card</p>; }",
    });
    expect(result).toMatchObject({ ok: true, diagnostics: [] });
    const unreadable = await check({
      "decks/a/deck.mdx": "<Card />",
      "decks/a/components/index.tsx": "export const Card = ;",
    });
    expect(unreadable.diagnostics).toEqual([]);
  });

  it("keeps checking other decks after one fails to compile and writes nothing", async () => {
    const cwd = await project({
      "decks/bad/deck.mdx": "# One\n\n---\n\n<Hero",
      "decks/good.mdx": "---\ntitel: Good\n---\n\n# Good",
    });
    const before = (await readdir(cwd)).sort();
    const result = await checkDecks({ cwd, root: "decks", mountPath: "/decks" });
    expect(result.ok).toBe(false);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ severity: "error", code: "mdx-compile-error", slide: 2 }),
      expect.objectContaining({ code: "unknown-frontmatter-key", sourcePath: "decks/good.mdx" }),
    ]);
    expect((await readdir(cwd)).sort()).toEqual(before);
  });
});

describe("hono-decks check", () => {
  async function run(cwd: string, ...args: string[]) {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const { exitCode } = await runHonoDecksCli({
      argv: ["check", ...args],
      cwd,
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line),
    });
    return { exitCode, stdout: stdout.join("\n"), stderr: stderr.join("\n") };
  }

  it("prints hints, fails on warnings only with --strict, and supports JSON", async () => {
    const cwd = await project({ "decks/a.mdx": "# One\n\n---\nlayuot: center\n---\n\n# Two" });
    const text = await run(cwd);
    expect(text.exitCode).toBe(0);
    expect(text.stdout).toBe(
      [
        "decks/a.mdx",
        '  slide 2  warning  Unknown slide frontmatter key "layuot" is preserved in meta. [unknown-frontmatter-key]',
        '    Hint: Did you mean "layout"?',
        "",
        "Checked 1 deck: 0 errors, 1 warning.",
      ].join("\n"),
    );
    expect((await run(cwd, "--strict")).exitCode).toBe(1);
    const json = JSON.parse((await run(cwd, "--json")).stdout);
    expect(json).toMatchObject({ ok: true, decks: ["decks/a.mdx"], diagnostics: [{ slide: 2, severity: "warning" }] });
  });

  it("returns parseable JSON when the config is missing and rejects unknown options", async () => {
    const cwd = await project({});
    const missing = await run(cwd, "--config", "none.ts", "--json");
    expect(missing.exitCode).toBe(1);
    expect(JSON.parse(missing.stdout)).toMatchObject({ ok: false, diagnostics: [{ code: "check-failed" }] });
    const unknown = await run(cwd, "--fix");
    expect(unknown.exitCode).toBe(1);
    expect(unknown.stderr).toContain("Unknown option: --fix");
  });
});

describe("component analysis", () => {
  it("reads export forms without running the module", () => {
    const { names, complete } = readComponentExports(
      `function A() {}\nconst B = { client: true, component: A };\nexport { A, B as Renamed };\nexport { C } from "./c";\nexport const D = { component: A };\nexport class E {}`,
    );
    expect(complete).toBe(true);
    expect(Object.fromEntries(names)).toEqual({
      A: "function",
      Renamed: "island",
      C: "unknown",
      D: "definition",
      E: "unknown",
    });
  });

  it("ignores components the MDX imports or defines", () => {
    expect(
      readComponentUses(
        "<Local /> <Ui.Card /> <Other />",
        'import * as Ui from "./ui";\nexport const Local = () => null;',
      ),
    ).toEqual([{ name: "Other", client: false }]);
  });

  it("suggests only close names", () => {
    expect(closestName("layuot", ["layout", "title"])).toBe("layout");
    expect(closestName("zzz", ["layout", "title"])).toBeUndefined();
  });
});
