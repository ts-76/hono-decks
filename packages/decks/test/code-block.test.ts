import { describe, expect, it } from "vite-plus/test";
import { compileMdxModuleDecks } from "../src/generator/mdx-module-generator";
import { parseCodeOptions, parseCodeSteps } from "../src/generator/mdx/code-block";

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
