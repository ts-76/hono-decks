import { describe, expect, it } from "vite-plus/test";
import { compileMdxModuleDecks } from "../src/generator/mdx-module-generator";
import { renderMermaid } from "../src/generator/mdx/mermaid";
import { builtInSlideComponents } from "../src/renderer/jsx-renderer";

const FLOW = "flowchart LR\n  A[書く] --> B[配信する]";

async function compileDeck(body: string) {
  const { decks } = await compileMdxModuleDecks({
    root: "decks",
    outDir: ".hono-decks",
    decks: [{ slug: "demo", sourcePath: "decks/demo/deck.mdx", kind: "directory", assetPaths: [] }],
    readText: async () => body,
  });
  return decks[0]!.slideModules.map(({ code }) => code);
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

  it("renders the drawing at the surrounding text size", async () => {
    const diagram = builtInSlideComponents.MermaidDiagram!.component({ svg: "<svg></svg>", width: "12.5em" });
    expect(String(diagram)).toBe(
      '<figure class="hono-decks-diagram"><div class="hono-decks-diagram-canvas" style="width:12.5em"><svg></svg></div></figure>',
    );
    const unsafe = builtInSlideComponents.MermaidDiagram!.component({ svg: "", width: "1em;color:red" });
    expect(String(unsafe)).toContain('style="width:100%"');
  });
});
