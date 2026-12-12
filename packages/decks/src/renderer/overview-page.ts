import { overview, presentation } from "./style-bundle.js";
import { resolveMessages, formatMessage, formatSlideCount, type DeckMessageOverrides } from "../shared/messages";
import { escapeHtml } from "../shared/html";
import type { CompiledDeck } from "../deck/model";
import { documentNonceAttribute, type ResolvedDeckDocument } from "../server/document";
import { renderCompiledSlideAsync } from "./compiled-render";
import { renderControlIconHtml } from "./control-icons";
import { localizedSlideComponents, type SlideComponentInput, type SlideComponentRegistry } from "./jsx-renderer";
import { mergeComponentInputs, presentationPageTitle } from "./presentation-page";
import { composeStylesheet } from "./style-layers";

export interface RenderDeckOverviewPageInput {
  deck: CompiledDeck;
  /** Viewer URL each thumbnail links to, with `?slide=N` appended. */
  viewerPath: string;
  /** 1-based slide to highlight and scroll into view (the viewer's current slide). */
  currentSlide?: number;
  style?: string;
  components?: SlideComponentRegistry | Record<string, SlideComponentInput>;
  document?: ResolvedDeckDocument;
  messages?: DeckMessageOverrides;
}

/**
 * Renders every slide as a statically rendered thumbnail in a responsive grid.
 * Thumbnails keep the deck's theme and 1920×1080 composition and are scaled to
 * the grid column; each one opens the viewer at that slide.
 */
export async function renderDeckOverviewPageAsync(input: RenderDeckOverviewPageInput): Promise<string> {
  const { deck } = input;
  const document = input.document ?? { lang: "en", head: "" };
  const messages = resolveMessages(document.lang, input.messages);
  const nonceAttribute = documentNonceAttribute(document.nonce);
  const components = {
    ...localizedSlideComponents(messages, document.nonce),
    ...mergeComponentInputs(deck.componentRegistry, input.components),
  };
  const title = presentationPageTitle(deck);
  const count = deck.slides.length;
  const digits = String(count).length;
  const cards = await Promise.all(
    deck.slides.map(async (slide, position) => {
      const number = position + 1;
      const label = slide.meta.title ?? formatMessage(messages.slide, { number });
      const href = `${input.viewerPath}?slide=${number}`;
      const current = input.currentSlide === number;
      const body = await renderCompiledSlideAsync(slide, deck.assets, {
        components,
        deck,
        speakerNotes: false,
        slideState: "active",
      });
      // Slides may contain their own links, so the thumbnail sits beside the card link
      // (never inside it) and the link's ::after stretches over the whole item.
      return `<li class="hono-decks-overview-item"><div class="hono-decks-overview-thumb" aria-hidden="true" inert><div class="hono-decks-deck">${body}</div></div><a class="hono-decks-overview-card" href="${escapeHtml(href)}" data-slide-number="${number}"${current ? ' aria-current="true"' : ""}><span class="hono-decks-overview-number">${String(number).padStart(digits, "0")}</span><span class="hono-decks-overview-label">${escapeHtml(label)}</span></a></li>`;
    }),
  );

  return `<!doctype html>
<html lang="${escapeHtml(document.lang)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(formatMessage(messages.overviewTitle, { title }))}</title>
  <style data-hono-decks-presentation-style${nonceAttribute}>${composeStylesheet({ layers: presentation + overview, theme: deck.themeStyle, app: input.style })}</style>
  ${document.head}
</head>
<body data-hono-decks-overview>
  <header class="hono-decks-overview-header">
    <a class="hono-decks-overview-back" href="${escapeHtml(input.viewerPath)}">${renderControlIconHtml("previous")}<span>${escapeHtml(messages.viewer)}</span></a>
    <div class="hono-decks-overview-heading">
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(formatSlideCount(messages, count))}</p>
    </div>
  </header>
  <main class="hono-decks-overview">
    <ol class="hono-decks-overview-grid" data-hono-decks-overview-grid>${cards.join("")}</ol>
  </main>
  ${renderOverviewScript(document.nonce)}
</body>
</html>`;
}

/** Scales thumbnails to the grid column and brings the viewer's current slide into view. */
function renderOverviewScript(nonce?: string): string {
  return `<script${documentNonceAttribute(nonce)}>
(() => {
  const grid = document.querySelector("[data-hono-decks-overview-grid]");
  const thumb = grid?.querySelector(".hono-decks-overview-thumb");
  if (!grid || !thumb) return;
  const width = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--hono-decks-width")) || 1920;
  const fit = () => document.body.style.setProperty("--hono-decks-overview-scale", String(thumb.clientWidth / width));
  fit();
  if ("ResizeObserver" in window) new ResizeObserver(fit).observe(thumb);
  else window.addEventListener("resize", fit);
  const current = grid.querySelector("[aria-current]");
  if (current) {
    current.scrollIntoView({ block: "center" });
    current.focus({ preventScroll: true });
  }
})();
  </script>`;
}
