import type { HtmlEscapedString } from "hono/utils/html";
import { describe, expect, it } from "vite-plus/test";
import { compileMdxModuleDecks } from "../src/generator/mdx-module-generator";
import { renderMermaid } from "../src/generator/mdx/mermaid";
import { builtInSlideComponents } from "../src/renderer/jsx-renderer";

const FLOW = "flowchart LR\n  A[書く] --> B[配信する]";

async function compileDeck(body: string, files: Record<string, string> = {}) {
  const { decks } = await compileMdxModuleDecks({
    root: "decks",
    outDir: ".hono-decks",
    decks: [{ slug: "demo", sourcePath: "decks/demo/deck.mdx", kind: "directory", assetPaths: [] }],
    readText: async (path) => files[path] ?? body,
  });
  return Object.assign(
    decks[0]!.slideModules.map(({ code }) => code),
    { warnings: decks[0]!.deck.warnings },
  );
}

describe("Mermaid diagrams", () => {
  it("draws a code fence while compiling", async () => {
    const [code] = await compileDeck(`# Flow\n\n\`\`\`mermaid\n${FLOW}\n\`\`\``);
    expect(code).toContain("MermaidDiagram");
    expect(code).toContain("書く");
    expect(code).toContain("<svg");
    expect(code).not.toContain("flowchart LR");
    expect(code).not.toContain('from "pele"');
  });

  it("keeps the source with <CodeBlock> and leaves other languages alone", async () => {
    const [component, other] = await compileDeck(
      '<CodeBlock lang="mermaid">\ngraph LR\n</CodeBlock>\n\n---\n\n```ts\nconst mermaid = 1\n```',
    );
    expect(component).not.toContain("<svg");
    expect(component).toContain("graph LR");
    expect(other).not.toContain("<svg");
  });

  it("loads a diagram file and shows a title", async () => {
    const files = { "docs/flow.mmd": FLOW };
    for (const fence of ['```mermaid file="/docs/flow.mmd" title="Flow"', '```file="/docs/flow.mmd" title="Flow"']) {
      const [code] = await compileDeck(`${fence}\n\`\`\``, files);
      expect(code).toContain("配信する");
      expect(code).toContain('filename: "Flow"');
    }
  });

  it("gives every diagram in the deck its own IDs", async () => {
    const ids = (code: string) => [...code.matchAll(/ id=\\"([^"\\]+)/g)].map((match) => match[1]!);
    const chart = "```mermaid\nsankey-beta\nA,B,10\nB,C,5\n```";
    const all = (await compileDeck(`${chart}\n\n${chart}\n\n---\n\n${chart}`)).flatMap(ids);
    expect(all.length).toBeGreaterThanOrEqual(6);
    expect(new Set(all).size).toBe(all.length);
  });

  it("warns that line numbers do nothing", async () => {
    const { warnings } = await compileDeck(`\`\`\`mermaid {2}\n${FLOW}\n\`\`\``);
    expect(warnings).toEqual([expect.objectContaining({ code: "unsupported-code-option", slideIndex: 0 })]);
  });

  it("draws the same output every time, without scripts or inline style sheets", async () => {
    const gantt = "gantt\n  dateFormat YYYY-MM-DD\n  section A\n  Plan :a1, 2020-01-01, 9000d";
    for (const source of [FLOW, gantt, "sequenceDiagram\n  A->>B: hi", "classDiagram\n  A <|-- B", 'pie\n  "a" : 1']) {
      const first = await renderMermaid(source, "x-");
      expect(await renderMermaid(source, "x-")).toEqual(first);
      // A deck may be served with a CSP that allows only nonced scripts and styles.
      expect(first.svg).not.toMatch(/<(?:script|style|foreignObject)\b/i);
      expect(first.svg).toContain("font-family:var(--pele-font,inherit)");
      expect(first.width).toMatch(/^[\d.]+em$/);
    }
  });

  it("reports a broken diagram with its slide", async () => {
    await expect(compileDeck("# One\n\n---\n\n```mermaid\nflowchart LR\n  A[open\n```")).rejects.toThrow(
      /slide 2: Mermaid diagram could not be drawn\. Parse error on line 2/,
    );
  });

  it("renders the drawing at the surrounding text size", () => {
    const render = (props: Record<string, unknown>) =>
      `${builtInSlideComponents.MermaidDiagram!.component(props) as HtmlEscapedString}`;
    expect(render({ svg: "<svg></svg>", width: "12.5em" })).toBe(
      '<figure class="hono-decks-diagram"><div class="hono-decks-diagram-canvas" style="width:12.5em"><svg></svg></div></figure>',
    );
    expect(render({ svg: "", width: "1em;color:red" })).toContain('style="width:100%"');
  });
});
