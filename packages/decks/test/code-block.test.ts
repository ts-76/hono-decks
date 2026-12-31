import { describe, expect, it } from "vite-plus/test";
import { compileMdxModuleDecks } from "../src/generator/mdx-module-generator";
import { parseCodeOptions, parseCodeSteps } from "../src/generator/mdx/code-block";
import { resolveCodeFile, selectCode } from "../src/generator/mdx/code-file";

const CODE = "const a = 1\nconst b = 2\nconst c = 3";

async function compileSlide(body: string, files: Record<string, string> = {}) {
  const { decks } = await compileMdxModuleDecks({
    root: "decks",
    outDir: ".hono-decks",
    decks: [{ slug: "demo", sourcePath: "decks/demo/deck.mdx", kind: "directory", assetPaths: [] }],
    readText: async (path) => {
      const text = { "decks/demo/deck.mdx": body, ...files }[path];
      if (text === undefined) throw Object.assign(new Error(`ENOENT: ${path}`), { code: "ENOENT" });
      return text;
    },
  });
  const [deck] = decks;
  const code = deck!.slideModules[0]!.code;
  const literal = /highlightedHtml: ("(?:[^"\\]|\\.)*")/.exec(code)?.[1];
  return { code, html: literal ? (JSON.parse(literal) as string) : "", warnings: deck!.deck.warnings };
}

/** The text between tags. Highlighted code never contains a raw "<". */
const text = (html: string) =>
  html
    .split("<")
    .map((part) => part.slice(part.indexOf(">") + 1))
    .join("");

/** 1-based numbers of the lines that are toned down. */
function dimmedLines(html: string): number[] {
  return [...html.matchAll(/<span class="line"([^>]*)>/g)].flatMap(([, attributes], index) =>
    attributes!.includes("data-code-dimmed") ? [index + 1] : [],
  );
}

describe("code fence options", () => {
  it("reads line numbers, ranges, and steps", () => {
    expect(parseCodeSteps("2")).toEqual([[2]]);
    expect(parseCodeSteps("4, 1-2")).toEqual([[1, 2, 4]]);
    expect(parseCodeSteps("2-3|5|all|*")).toEqual([[2, 3], [5], "all", "all"]);
  });

  it.each(["", "0", "3-1", "a", "2||3", "2|", "1-999999"])("rejects %j", (value) => {
    expect(parseCodeSteps(value)).toBeUndefined();
  });

  it("reads a title in any order and quoting style", () => {
    expect(parseCodeOptions('{2|3} title="src/my server.ts"')).toEqual({
      title: "src/my server.ts",
      steps: [[2], [3]],
      unsupported: [],
    });
    expect(parseCodeOptions("filename='a {b}.ts' {1}")).toMatchObject({ title: "a {b}.ts", steps: [[1]] });
    expect(parseCodeOptions(null)).toEqual({ unsupported: [] });
  });

  it("lists options that would have no effect", () => {
    expect(parseCodeOptions('{monaco} lines=true twoslash [a.ts] title=""').unsupported).toEqual([
      "{monaco}",
      "lines=true",
      "twoslash",
      "[a.ts]",
      'title=""',
    ]);
  });
});

describe("compiled code blocks", () => {
  it("tones down the other lines and shows the title", async () => {
    const { code, html, warnings } = await compileSlide(`\`\`\`ts {2} title="server.ts"\n${CODE}\n\`\`\``);
    expect(dimmedLines(html)).toEqual([1, 3]);
    expect(html).not.toContain("data-hono-decks-code-steps");
    expect(code).toContain('filename: "server.ts"');
    expect(warnings).toEqual([]);
  });

  it("stores the steps and starts with the first one", async () => {
    const { html } = await compileSlide(`\`\`\`ts {1-2|3|all}\n${CODE}\n\`\`\``);
    expect(dimmedLines(html)).toEqual([3]);
    const steps = /data-hono-decks-code-steps="([^"]*)"/.exec(html)?.[1];
    expect(JSON.parse(steps!.replace(/&#x22;|&quot;/g, '"'))).toEqual([[1, 2], [3], "all"]);
  });

  it("leaves ordinary code blocks unchanged", async () => {
    const { html, warnings } = await compileSlide(`\`\`\`ts\n${CODE}\n\`\`\``);
    expect(dimmedLines(html)).toEqual([]);
    expect(html).toContain('<pre class="shiki github-dark"');
    expect(warnings).toEqual([]);
  });

  it.each(['highlight="2"', "highlight={2}", 'highlight={"2"}'])("applies <CodeBlock %s>", async (attribute) => {
    const { html } = await compileSlide(`<CodeBlock lang="ts" ${attribute}>{\`${CODE}\`}</CodeBlock>`);
    expect(dimmedLines(html)).toEqual([1, 3]);
    expect(html).not.toContain("`");
  });

  it("does not highlight the source of a computed child", async () => {
    const { code, html } = await compileSlide('export const sample = "x"\n\n<CodeBlock lang="ts">{sample}</CodeBlock>');
    expect(html).toBe("");
    expect(code).toContain("children: sample");
  });

  it("warns about options without an effect and missing lines", async () => {
    const { warnings } = await compileSlide(
      `# One\n\n\`\`\`ts {2,9} titel="a.ts"\n${CODE}\n\`\`\`\n\n<CodeBlock highlight="x">text</CodeBlock>`,
    );
    expect(warnings.map(({ code, message, hint, slideIndex }) => [code, message, hint, slideIndex])).toEqual([
      [
        "unsupported-code-option",
        'Code block option titel="a.ts" is not supported and has no effect.',
        'Did you mean title="…"?',
        0,
      ],
      ["code-line-out-of-range", "A code block highlights line 9, but it has 3 lines.", undefined, 0],
      [
        "unsupported-code-option",
        'CodeBlock highlight="x" is not a list of line numbers and has no effect.',
        'Use highlight="2", highlight="2-3,7", or steps such as highlight="2-3|5|all".',
        0,
      ],
    ]);
  });
});

const SERVER = `import { Hono } from "hono"

// #region app
const app = new Hono()

  // #region routes
  app.get("/", (c) => c.text("ok"))
    app.get("/b", handler)
  // #endregion
// #endregion

export default app
`;

describe("code files", () => {
  const files = { "src/server.ts": SERVER, "decks/demo/demo.py": "# region 挨拶\nprint(1)\n# endregion\n" };

  it.each([
    ["./sample.ts", "decks/demo/sample.ts"],
    ["sample.ts", "decks/demo/sample.ts"],
    ["../shared/a.ts", "decks/shared/a.ts"],
    ["../../src/a.ts", "src/a.ts"],
    ["/src/a.ts", "src/a.ts"],
  ])("resolves %s", (reference, path) => {
    expect(resolveCodeFile(reference, "decks/demo/deck.mdx")).toEqual({ path });
  });

  it.each(["../../../secret", "/../secret", "/src/../../secret"])("rejects %s outside the project", (reference) => {
    expect(() => resolveCodeFile(reference, "decks/demo/deck.mdx")).toThrow("is outside the project");
  });

  it("selects regions and lines without markers or shared indentation", () => {
    const select = (part?: string) => selectCode(SERVER, { path: "a.ts", part });
    expect(select("routes")).toBe('app.get("/", (c) => c.text("ok"))\n  app.get("/b", handler)');
    expect(select("app").split("\n")[0]).toBe("const app = new Hono()");
    expect(select("app")).not.toContain("region");
    expect(select("L7-L8")).toBe(select("routes"));
    expect(select("L12")).toBe("export default app");
    expect(select()).toBe(SERVER.trimEnd());
  });

  it("reads markers in other comment styles", () => {
    const select = (source: string) => selectCode(source, { path: "a", part: "my part" });
    expect(select("<!-- #region my part -->\n<p/>\n<!-- #endregion -->")).toBe("<p/>");
    expect(select("/* #region my part */\n.a {}\n/* #endregion */")).toBe(".a {}");
    expect(select("-- #region my part\nselect 1\n-- #endregion")).toBe("select 1");
    expect(select('#region my part\nregion = "us"\n// region of interest\n#endregion')).toBe(
      'region = "us"\n// region of interest',
    );
  });

  it.each([
    ["rotes", 'Region "rotes" was not found in "a.ts". Did you mean "routes"?'],
    ["L1-L99", 'Code file "a.ts" has 12 lines, so "L1-L99" cannot be shown.'],
    ["L3", undefined],
    ["L2", 'Code file "a.ts" has no code in "L2".'],
  ])("explains a wrong part %s", (part, message) => {
    const select = () => selectCode(SERVER, { path: "a.ts", part });
    if (message) expect(select).toThrow(message);
    else expect(select()).toBe("// #region app");
  });

  it("requires a matching end marker", () => {
    expect(() => selectCode("// #region a\nx", { path: "a.ts", part: "a" })).toThrow("has no matching #endregion");
  });

  it("loads the file, infers its language, and highlights lines of the excerpt", async () => {
    const { code, html, warnings } = await compileSlide(
      '```file="../../src/server.ts#routes" {2} title="server.ts"\n```',
      files,
    );
    expect(text(html)).toBe('app.get("/", (c) => c.text("ok"))\n  app.get("/b", handler)');
    expect(dimmedLines(html)).toEqual([1]);
    expect(code).toContain('lang: "ts"');
    expect(code).toContain('filename: "server.ts"');
    expect(warnings).toEqual([]);
    expect(text((await compileSlide('```python file="./demo.py#挨拶"\n```', files)).html)).toBe("print(1)");
  });

  it.each([
    ['```ts file="./none.ts"\n```', 'slide 1: Code file "decks/demo/none.ts" was not found.'],
    ['```ts file="/src/server.ts"\nconst a = 1\n```', 'A code block with file="/src/server.ts" must be empty.'],
  ])("fails with the slide number for %s", async (body, message) => {
    await expect(compileSlide(body, files)).rejects.toThrow(message);
  });
});
