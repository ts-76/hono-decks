export interface MermaidDiagram {
  svg: string;
  /** Natural width in ems of the diagram's own text. */
  width: string;
}

const FONT_SIZE = 16;

/** Draws a Mermaid diagram during compilation, so neither the Worker nor the browser loads a renderer. */
export async function renderMermaid(source: string, idPrefix: string): Promise<MermaidDiagram> {
  // Decks without diagrams never load the renderer.
  const { render } = await import("pele");
  try {
    // A fixed clock drops the "today" line of Gantt charts, which would otherwise change every build.
    const { svg, width } = render(source, { fontSize: FONT_SIZE, idPrefix, now: 0 });
    return {
      // Use the deck's font unless the theme sets --pele-font.
      svg: svg.replace("font-family:var(--pele-font,sans-serif)", "font-family:var(--pele-font,inherit)"),
      width: `${Number((width / FONT_SIZE).toFixed(2))}em`,
    };
  } catch (error) {
    throw new Error(`Mermaid diagram could not be drawn. ${error instanceof Error ? error.message : String(error)}`);
  }
}
