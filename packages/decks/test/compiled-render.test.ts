import { Hono } from "hono";
import { describe, expect, it } from "vite-plus/test";
import { jsx } from "hono/jsx/jsx-runtime";
import {
  defineSlideComponents,
  renderCompiledDeck,
  renderCompiledSlide,
  renderCompiledSlideAsync,
  renderCompiledDeckPage,
  renderCompiledDeckPageAsync,
} from "../src/renderer/compiled-render";
import { builtInSlideComponents } from "../src/renderer/jsx-renderer";
import type { CompiledDeck } from "../src/deck/model";
import { compileMarkdown } from "../src/compiler/compiler";
import { decksRouter } from "../src/server/router";
import { manifestDeckSource } from "../src/source/manifest-source";

const deck = {
  slug: "deck1",
  sourcePath: "decks/deck1/deck.mdx",
  kind: "directory",
  meta: { title: "Deck One", presenter: true, meta: {} },
  slides: [
    {
      index: 0,
      meta: { title: "Intro", layout: "cover", className: "hero", notes: "Say hello", meta: {} },
      html: "<h1>Intro</h1>",
      components: [],
      notes: "Say hello",
    },
    {
      index: 1,
      meta: { title: "Details", layout: "default", meta: {} },
      html: "<h2>Details</h2>",
      components: [],
    },
  ],
  assets: [],
  warnings: [{ code: "x-component", message: "Unsupported component" }],
} satisfies CompiledDeck;

describe("compiled deck rendering", () => {
  it("renders function bodies consistently in sync and async APIs", async () => {
    const slide = { ...deck.slides[0], render: () => jsx("h1", { children: "Function body" }) };
    expect(renderCompiledSlide(slide)).toBe(await renderCompiledSlideAsync(slide));
    expect(renderCompiledSlide(slide)).toContain("<h1>Function body</h1>");
  });

  it("rejects async function bodies in the sync API with an actionable error", async () => {
    const slide = { ...deck.slides[0], render: async () => jsx("p", { children: "Async body" }) };
    expect(() => renderCompiledSlide(slide)).toThrow("requires renderCompiledSlideAsync()");
    expect(await renderCompiledSlideAsync(slide)).toContain("<p>Async body</p>");
    const nestedAsync = {
      ...deck.slides[0],
      render: () => jsx(async () => jsx("p", { children: "Nested async" }), {}),
    };
    expect(() => renderCompiledSlide(nestedAsync)).toThrow("Use the async rendering API");
    expect(await renderCompiledSlideAsync(nestedAsync)).toContain("Nested async");
    expect(() =>
      renderCompiledSlide({
        ...slide,
        render: async () => {
          throw new Error("Rejected render");
        },
      }),
    ).toThrow("requires renderCompiledSlideAsync()");
    await Promise.resolve();
  });

  it("fails explicitly for a build summary mistakenly passed as a runtime slide", async () => {
    const summary = { index: 0, meta: { meta: {} }, modulePath: "generated/slide-0.js" };
    expect(() => renderCompiledSlide(summary as never)).toThrow("compileDecks() returns build information only");
    await expect(renderCompiledSlideAsync(summary as never)).rejects.toThrow(
      "compileDecks() returns build information only",
    );
  });

  it("exposes Fire without a built-in Fragment authoring component", () => {
    expect(builtInSlideComponents.Fire).toBeDefined();
    expect("Fragment" in builtInSlideComponents).toBe(false);
  });

  it("renders slides with stable presentation metadata", () => {
    const html = renderCompiledDeck(deck);

    expect(html).toContain('data-deck-slug="deck1"');
    expect(html).toContain('data-slide-index="0"');
    expect(html).toContain("layout-cover");
    expect(html).toContain("hero");
    expect(html).toContain("<h1>Intro</h1>");
    expect(html).toContain('class="speaker-notes" hidden');
    expect(html).toContain("Say hello");
  });

  it("renders slide transition frontmatter as stable DOM metadata", () => {
    const html = renderCompiledDeck({
      ...deck,
      slides: [
        {
          ...deck.slides[0],
          meta: {
            ...deck.slides[0].meta,
            transition: "slide-left",
            transitionDuration: "420ms",
            transitionEasing: "ease-in-out",
          },
        },
      ],
    });

    expect(html).toContain('data-transition="slide-left"');
    expect(html).toContain("--hono-decks-slide-transition-duration:420ms");
    expect(html).toContain("--hono-decks-slide-transition-easing:ease-in-out");
    expect(html).toContain('data-slide-state="inactive"');
  });

  it("renders explicit Fire components with stable reveal attributes", async () => {
    const html = await renderCompiledDeckPageAsync({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "Fire",
                props: {},
                children: [{ type: "text", value: "Second reveal" }],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain("<div data-hono-decks-fire");
    expect(html).not.toContain("data-fire-order");
    expect(html).toContain("Second reveal");
  });

  it("renders absolute and relative Fire positions", async () => {
    const html = await renderCompiledDeckPageAsync({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "Fire",
                props: { at: 2 },
                children: [{ type: "text", value: "Absolute reveal" }],
              },
              {
                type: "component",
                name: "Fire",
                props: { at: "+2" },
                children: [{ type: "text", value: "Relative reveal" }],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain('data-fire-at="2"');
    expect(html).toContain('data-fire-at="+2"');
  });

  it("rejects invalid Fire positions in programmatic slide nodes", async () => {
    await expect(
      renderCompiledDeckPageAsync({
        deck: {
          ...deck,
          slides: [
            {
              ...deck.slides[0],
              nodes: [
                {
                  type: "component",
                  name: "Fire",
                  props: { at: 1.5 },
                  children: [{ type: "text", value: "Invalid reveal" }],
                },
              ],
            },
          ],
        },
        mountPath: "/slides",
      }),
    ).rejects.toThrow('The Fire "at" prop accepts a non-negative integer or a relative string such as "+1".');
  });

  it("rejects Fire ordering in programmatic slide nodes", async () => {
    await expect(
      renderCompiledDeckPageAsync({
        deck: {
          ...deck,
          slides: [
            {
              ...deck.slides[0],
              nodes: [
                {
                  type: "component",
                  name: "Fire",
                  props: { order: 2 },
                  children: [{ type: "text", value: "Second reveal" }],
                },
              ],
            },
          ],
        },
        mountPath: "/slides",
      }),
    ).rejects.toThrow('The Fire "order" prop is not supported. Fires reveal in source order.');
  });

  it("renders Fire effects as stable reveal metadata", async () => {
    const html = await renderCompiledDeckPageAsync({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "Fire",
                props: { effect: "fade-up" },
                children: [{ type: "text", value: "Animated reveal" }],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain("data-hono-decks-fire");
    expect(html).toContain('data-fire-effect="fade-up"');
    expect(html).toContain(":where([data-fire-effect=fade-up]){--fire-transform: translateY(0.85rem)}");
    expect(html).toContain("@media(prefers-reduced-motion:reduce)");
  });

  it("keeps custom Fire effect names and theme variables", async () => {
    const html = await renderCompiledDeckPageAsync({
      deck: {
        ...deck,
        themeStyle: '[data-fire-effect="blur-in"]{--fire-filter:blur(12px);--fire-duration:.32s}',
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "Fire",
                props: { effect: "blur-in" },
                children: [{ type: "text", value: "Custom reveal" }],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain('data-fire-effect="blur-in"');
    expect(html).toContain("--fire-filter:blur(12px)");
    expect(html).toContain("--fire-duration:.32s");
    expect(html).toContain("filter var(--fire-duration) var(--fire-easing)");
  });

  it("renders a full page as a clean presentation surface with warnings", () => {
    const html = renderCompiledDeckPage({ deck, mountPath: "/decks" });

    expect(html).toContain("<!doctype html>");
    expect(html).toContain("<title>Deck One</title>");
    expect(html).not.toContain("data-hono-decks-controls");
    expect(html).not.toContain('data-action="next"');
    expect(html).not.toContain('data-action="fullscreen"');
    expect(html).not.toContain("data-timer");
    expect(html).toContain('document.addEventListener("keydown"');
    expect(html).toContain("requestFullscreen");
    expect(html).toContain("data-presenter-mode");
    expect(html).toContain("data-overview-mode");
    expect(html).toContain("Unsupported component");
    expect(html).not.toContain("/edit");
  });

  it("shows warnings to authors but not to the audience or in print", async () => {
    const shown = (html: string) => html.includes('<aside class="hono-decks-warnings"');
    const input = { deck, mountPath: "/decks" };
    expect(shown(renderCompiledDeckPage({ ...input, dev: true }))).toBe(true);
    expect(shown(renderCompiledDeckPage({ ...input, dev: false }))).toBe(false);
    expect(shown(renderCompiledDeckPage({ ...input, dev: true, printPreview: true }))).toBe(false);

    for (const [dev, path, expected] of [
      [true, "render", true],
      [true, "presentation", true],
      [true, "print", false],
      [false, "render", false],
      [false, "presentation", false],
      [false, "print", false],
    ] as const) {
      const app = new Hono().route("/decks", decksRouter({ source: manifestDeckSource({ decks: [deck] }), dev }));
      const html = await (await app.request(`/decks/${deck.slug}/${path}`)).text();
      expect(shown(html), `${path} dev=${dev}`).toBe(expected);
    }
  });

  it("keeps external asset diagnostics out of pages without hiding other warnings", async () => {
    const compiled = await compileMarkdown({
      slug: "external",
      sourcePath: "decks/external.mdx",
      kind: "single-file",
      markdown: '# Slide\n\n![Logo](https://cdn.example.com/logo.png)\n\n<a href="https://example.com">Link</a>',
    });
    expect(compiled.warnings).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "external-asset-unverified" })]),
    );
    for (const render of [renderCompiledDeckPage, renderCompiledDeckPageAsync]) {
      const html = await render({ deck: compiled, mountPath: "/decks" });
      expect(html).not.toContain('<aside class="hono-decks-warnings"');
      expect(html).toContain("https://cdn.example.com/logo.png");
      expect(html).toContain("https://example.com");

      const mixed = {
        ...compiled,
        warnings: [...compiled.warnings, { code: "test-warning", message: "Other warning" }],
      };
      const mixedHtml = await render({ deck: mixed, mountPath: "/decks" });
      expect(mixedHtml).toContain(
        '<aside class="hono-decks-warnings" tabindex="0" aria-label="スライドの警告"><p>Other warning</p></aside>',
      );
      expect(mixedHtml).not.toContain("asset existence cannot be verified");
    }
  });

  it("injects deck-local theme CSS between package base CSS and router style", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        themeStyle: ".deck-local-theme{color:cyan}",
        themeSourcePath: "decks/deck1/theme.css",
      },
      mountPath: "/decks",
      style: ".router-escape-hatch{color:magenta}",
    } as Parameters<typeof renderCompiledDeckPage>[0]);

    const baseIndex = html.indexOf(":where(:root){color-scheme:light");
    const deckThemeIndex = html.indexOf(".deck-local-theme{color:cyan}");
    const routerStyleIndex = html.indexOf(".router-escape-hatch{color:magenta}");

    expect(baseIndex).toBeGreaterThanOrEqual(0);
    expect(deckThemeIndex).toBeGreaterThan(baseIndex);
    expect(routerStyleIndex).toBeGreaterThan(deckThemeIndex);
  });

  it("injects deck-local theme CSS into print preview pages", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        themeStyle: ".print-theme{background:white}",
        themeSourcePath: "decks/deck1/theme.css",
      },
      mountPath: "/decks",
      printPreview: true,
    } as Parameters<typeof renderCompiledDeckPage>[0]);

    expect(html).toContain('<html lang="ja" data-hono-decks-print-preview="true">');
    expect(html).toContain(".print-theme{background:white}");
    expect(html).toContain('params.get("autoprint") !== "1"');
    expect(html).toContain("window.requestAnimationFrame(() => window.print())");
  });

  it("publishes step state and advances fires before slides", async () => {
    const html = await renderCompiledDeckPageAsync({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "Fire",
                props: {},
                children: [{ type: "text", value: "First reveal" }],
              },
            ],
          },
          deck.slides[1],
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain("[data-hono-decks-fire]");
    expect(html).toContain("data-fire-hidden");
    expect(html).toContain("transition:visibility 0s linear 0s,opacity var(--fire-duration)");
    expect(html).toContain("transition-delay:var(--fire-duration),0s,0s,0s");
    expect(html).toContain("let stepIndex = 0");
    expect(html).toContain("let stepCount = 0");
    expect(html).toContain("function fireSchedule(slide)");
    expect(html).toContain('fire.getAttribute("data-fire-at")');
    expect(html).toContain("stepCount: Math.max(0, ...lastSteps)");
    expect(html).toContain("const visible = position <= stepIndex");
    expect(html).not.toContain("function fireOrder");
    expect(html).toContain("function readInitialState()");
    expect(html).toContain("function writePaginationState()");
    expect(html).toContain('params.set("slide", String(index + 1))');
    expect(html).toContain("applyInstantSlideChange(initialState.index, initialState.stepIndex)");
    expect(html).toContain("function handleCommand(action, commandIndex, commandStepIndex)");
    expect(html).toContain('handleCommand("next")');
    expect(html).toContain('handleCommand("previous")');
    expect(html).toContain("handleCommand(message.action, message.index, message.stepIndex)");
    expect(html).toContain(
      "window.__honoDecksPresentationRuntime = { command: handleCommand, refresh, getSnapshot, subscribe, play, pause }",
    );
    expect(html).toContain("let previousIndex = 0");
    expect(html).toContain("let isTransitioning = false");
    expect(html).toContain("let pendingNavigation = null");
    expect(html).toContain("data-slide-state");
    expect(html).toContain("data-slide-direction");
    expect(html).toContain("function transitionForSlide");
    expect(html).toContain("function waitForSlideTransition");
    expect(html).toContain('slide.addEventListener("transitionend", onTransitionEnd)');
    expect(html).toContain('slide.removeEventListener("transitionend", onTransitionEnd)');
    expect(html).toContain("transitionDurationMs(outgoing)");
    expect(html).toContain("transitionDurationMs(incoming)");
    expect(html).toContain(
      "const expectedDuration = Math.max(transitionDurationMs(outgoing), transitionDurationMs(incoming))",
    );
    expect(html).toContain("const elapsed = performance.now() - startedAt");
    expect(html).toContain("if (elapsed >= Math.max(expectedDuration - 20, 0)) finish()");
    expect(html).toContain("document.startViewTransition");
    expect(html).toContain("queueNavigation(targetIndex, nextStepIndex)");
    expect(html).toContain("drainPendingNavigation()");
    expect(html).toContain(
      'const state = { type: "hono-decks:state", index, stepIndex, stepCount, slideCount: slides.length }',
    );
    expect(html).toContain('window.parent.postMessage(state, "*")');
    expect(html).toContain("window.opener.postMessage(state, window.location.origin)");
    expect(html).toContain("function next()");
    expect(html).toContain("function previous()");
    expect(html).toContain("function handleTouchStart(event)");
    expect(html).toContain("function handleTouchEnd(event)");
    expect(html).toContain("target.closest(\"a,button,input,select,textarea,[contenteditable],[role='button']\")");
    expect(html).toContain("const threshold = Math.max(48, window.innerWidth * 0.08)");
    expect(html).toContain('handleCommand(deltaX < 0 ? "next" : "previous")');
    expect(html).toContain('document.addEventListener("touchstart", handleTouchStart, { passive: true })');
    expect(html).toContain('document.addEventListener("touchend", handleTouchEnd, { passive: true })');
    expect(html).toContain("return index >= slides.length - 1 && stepIndex >= stepCount");
    expect(html).toContain("if (atEnd()) return");
    expect(html).toContain("if (stepIndex < stepCount)");
    expect(html).toContain("updateFires(stepIndex + 1)");
    expect(html).toContain("show(index + 1, 0)");
  });

  it("includes built-in slide transition CSS hooks", () => {
    const html = renderCompiledDeckPage({ deck, mountPath: "/decks" });

    expect(html).toContain("--hono-decks-transition-duration");
    expect(html).toContain("--hono-decks-transition-easing");
    expect(html.replace(/\s/g, "")).toContain(
      "var(--hono-decks-active-transition-duration,var(--hono-decks-slide-transition-duration,var(--hono-decks-transition-duration)))",
    );
    expect(html.replace(/\s/g, "")).toContain(
      "var(--hono-decks-active-transition-easing,var(--hono-decks-slide-transition-easing,var(--hono-decks-transition-easing)))",
    );
    expect(html).toContain("&[data-active-transition=fade][data-slide-state=entering]");
    expect(html).toContain("&[data-active-transition=fade-out][data-slide-state=leaving]");
    expect(html).toContain(
      "&[data-active-transition=slide-left][data-slide-direction=forward][data-slide-state=entering]",
    );
    expect(html).toContain(
      "&[data-active-transition=slide-right][data-slide-direction=backward][data-slide-state=leaving]",
    );
    expect(html).toContain("&[data-active-transition=view-transition]");
    expect(html).not.toContain('.slide[data-transition="zoom"]');
  });

  it("applies the incoming transition preset to the outgoing slide", () => {
    const html = renderCompiledDeckPage({ deck, mountPath: "/decks" });

    expect(html).toContain("data-active-transition");
    expect(html).toContain('slide.setAttribute("data-active-transition", transition)');
    expect(html).toContain("const timing = activeTransitionTiming(incoming)");
    expect(html).toContain('setSlideState(outgoing, "active", direction, transition, timing)');
    expect(html).toContain('setSlideState(outgoing, "leaving", direction, transition, timing)');
    expect(html).toContain('setSlideState(incoming, "entering", direction, transition, timing)');
  });

  it("keeps a 1920x1080 deck canvas and scales it inside the iframe viewport", () => {
    const html = renderCompiledDeckPage({ deck, mountPath: "/decks" });

    expect(html).toContain('class="hono-decks-stage"');
    expect(html).toContain('class="hono-decks-deck"');
    expect(html).toContain("data-hono-decks-deck");
    expect(html).toContain("--hono-decks-width:1920px");
    expect(html).toContain("--hono-decks-height:1080px");
    expect(html).toContain("font-size:32px");
    expect(html).toContain("html,body{margin:0;width:100%;height:100%;overflow:hidden}");
    expect(html).toContain(".hono-decks-stage{width:100vw;height:100vh");
    expect(html).toContain(
      ".hono-decks-deck{display:grid;gap:1rem;width:var(--hono-decks-width);height:var(--hono-decks-height)",
    );
    expect(html).toContain(":where(.slide){box-sizing:border-box;background:var(--hono-decks-background)");
    expect(html).toContain(".slide{aspect-ratio:16/9;overflow:hidden}");
    expect(html).toContain('<div class="hono-decks-slide-content">');
    expect(html).not.toContain(".hono-decks-stage{width:100vw;height:100vh;overflow:hidden;background:");
    expect(html).not.toContain(".slide{box-sizing:border-box;aspect-ratio:16/9;border:");
    expect(html).not.toContain("background:linear-gradient(145deg");
    expect(html).not.toContain("border-radius:24px");
    expect(html).toContain("transform-origin:left top");
    expect(html).toContain("grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);place-items:start");
    expect(html).toContain("box-sizing:border-box;transform-origin:left top");
    expect(html).toContain("function fitDeck()");
    expect(html).toContain("nearWidescreen ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY)");
    expect(html).toContain(
      'deck.style.setProperty("--hono-decks-fit", "translate(" + x + "px," + y + "px) scale(" + scale + ")")',
    );
    expect(html).toContain('window.addEventListener("resize", fitDeck)');
    expect(html).toContain("new ResizeObserver(fitDeck).observe(stage)");
    expect(html).toContain("@media(prefers-reduced-motion:reduce)");
    expect(html).not.toContain("html,body{margin:0;width:var(--hono-decks-width);height:var(--hono-decks-height)");
  });

  it("provides an opaque light default canvas without viewport-dependent content sizing", () => {
    const html = renderCompiledDeckPage({ deck: { ...deck, themeStyle: undefined }, mountPath: "/decks" });
    expect(html).toContain(":where(:root){color-scheme:light");
    expect(html).toContain("--hono-decks-background: #fff");
    expect(html).toContain("--hono-decks-color: #172033");
    expect(html).toContain("background:var(--hono-decks-background);color:var(--hono-decks-color);padding:1.8rem");
    expect(html).not.toMatch(/(?:padding|font-size|gap|max-height):[^;}]*[0-9](?:vw|vh)/);
    expect(html).not.toContain("@media(max-width:640px)");
  });

  it("prints slides as an A4 portrait handout with all fires visible", () => {
    const html = renderCompiledDeckPage({ deck, mountPath: "/decks" });

    expect(html).toContain("@page{size:A4 portrait;margin:12mm}");
    expect(html).toContain("@media print{");
    expect(html).toContain("@media print{:where(:root){color-scheme:light;color:#000}");
    expect(html).toContain("html,body{width:auto;height:auto;overflow:visible}");
    expect(html).toContain(".hono-decks-stage{display:block;width:auto;height:auto;overflow:visible}");
    expect(html).not.toContain("body[data-hono-decks-print-preview]{min-height:100vh;overflow:auto;background:");
    expect(html).not.toContain(
      ".hono-decks-stage{display:block;width:auto;height:auto;min-height:100vh;overflow:visible;background:",
    );
    expect(html).not.toContain("@media print{:root{background:");
    expect(html).not.toContain("html,body{width:auto;height:auto;overflow:visible;background:");
    expect(html).not.toContain(".hono-decks-stage{display:block;width:auto;height:auto;overflow:visible;background:");
    expect(html).toContain("body[data-hono-decks-print-preview] .slide{position:relative;");
    expect(html).toContain("--hono-decks-print-scale: 0.28");
    expect(html).toContain(
      ".hono-decks-deck{display:grid;grid-template-columns:1fr;grid-auto-rows:var(--hono-decks-print-slot-height);gap:var(--hono-decks-print-gap);width:calc(var(--hono-decks-print-slot-height) * 16 / 9);height:auto;margin:0 auto;transform:none}",
    );
    expect(html).toContain(
      ".slide{position:relative;width:100%;max-width:100%;height:var(--hono-decks-print-slot-height);aspect-ratio:16/9;justify-self:center;align-self:center;page-break-after:auto;break-after:auto;break-inside:avoid;transition:none;transform:none}",
    );
    expect(html).toContain("transform:var(--hono-decks-fit, none)");
    expect(html).toContain(".slide.layout-cover,.slide.layout-statement{display:block}");
    expect(html).toContain(
      ".hono-decks-slide-content{position:absolute;inset:0 auto auto 0;width:var(--hono-decks-width);height:var(--hono-decks-height);box-sizing:border-box;zoom:var(--hono-decks-print-scale);overflow:hidden}",
    );
    expect(html).toContain(".slide:nth-of-type(3n):not(:last-child){page-break-after:always;break-after:page}");
    expect(html).toContain("body:not([data-overview-mode]) .slide[hidden]{display:block}");
    expect(html).toContain("[data-hono-decks-fire]{visibility:visible;opacity:1;transform:none;filter:none}");
    expect(html).toContain(".slide[data-slide-state]{visibility:visible;opacity:1;transform:none}");
    expect(html).toContain("--hono-decks-print-slot-height: 80mm");
  });

  it("rewrites local relative asset image sources to manifest public paths", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            html: '<img src="./assets/image.png" alt="Local" />',
          },
        ],
        assets: [
          {
            sourcePath: "decks/deck1/assets/image.png",
            publicPath: "/slides/deck1/assets/image.png",
            type: "local",
            contentType: "image/png",
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain('src="/slides/deck1/assets/image.png"');
    expect(html).not.toContain('src="./assets/image.png"');
  });

  it("rewrites local relative Hero image sources to manifest public paths", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            html: '<section class="mdx-hero"><img src="./assets/hero.png" alt="Hero" /></section>',
            components: [
              {
                id: "deck1-0-0",
                name: "Hero",
                props: { image: "./assets/hero.png" },
                source: '<Hero image="./assets/hero.png" />',
              },
            ],
          },
        ],
        assets: [
          {
            sourcePath: "decks/deck1/assets/hero.png",
            publicPath: "/slides/deck1/assets/hero.png",
            type: "local",
            contentType: "image/png",
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain('src="/slides/deck1/assets/hero.png"');
    expect(html).not.toContain('src="./assets/hero.png"');
  });

  it("renders slide background frontmatter with local asset public paths", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            meta: { ...deck.slides[0].meta, background: "./assets/bg.png" },
          },
        ],
        assets: [
          {
            sourcePath: "decks/deck1/assets/bg.png",
            publicPath: "/slides/deck1/assets/bg.png",
            type: "local",
            contentType: "image/png",
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain('style="background-image:url(&quot;/slides/deck1/assets/bg.png&quot;)"');
  });

  it("renders registered Hono JSX components from compiled slide nodes", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "Columns",
                props: { gap: "wide" },
                children: [
                  {
                    type: "element",
                    tag: "div",
                    props: {},
                    children: [{ type: "text", value: "Left" }],
                  },
                  {
                    type: "element",
                    tag: "div",
                    props: {},
                    children: [{ type: "text", value: "Right" }],
                  },
                ],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
      components: defineSlideComponents({
        Columns: (props) =>
          jsx("section", {
            class: `columns columns-${String(props.gap)}`,
            children: props.children,
          }),
      }),
    });

    expect(html).toContain('class="columns columns-wide"');
    expect(html).toContain("<div>Left</div>");
    expect(html).toContain("<div>Right</div>");
    expect(html).not.toContain("mdx-component");
  });

  it("uses CSS variables for built-in component colors while preserving card structure", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "LinkCard",
                props: { href: "https://example.com", title: "Example" },
                children: [],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain("--hono-decks-card-background: #f1f5f9");
    expect(html).toContain("--hono-decks-border-color: #cbd5e1");
    expect(html).toContain(
      ":where(.hono-decks-link-card-anchor){display:grid;grid-template-columns:minmax(9rem,32%) minmax(0,1fr);gap:0.75rem;align-items:stretch;border:1px solid var(--hono-decks-border-color);border-radius:8px;background:var(--hono-decks-card-background);padding:1rem;color:inherit;text-decoration:none}",
    );
    expect(html).toContain('class="hono-decks-link-card"');
  });

  it("renders the built-in CodeBlock component with stable code metadata", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "CodeBlock",
                props: { lang: "ts", filename: "worker.ts", highlight: "2" },
                children: [
                  {
                    type: "text",
                    value: "const app = new Hono()\napp.get('/', (c) => c.text('<ok>'))",
                  },
                ],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain('class="hono-decks-code-block"');
    expect(html).toContain('data-lang="ts"');
    expect(html).toContain('data-filename="worker.ts"');
    expect(html).toContain('data-highlight="2"');
    expect(html).toContain('<figcaption class="hono-decks-code-caption">worker.ts</figcaption>');
    expect(html).toContain('<code class="language-ts" data-lang="ts">');
    expect(html).toContain("const app = new Hono()");
    expect(html).toContain("app.get(&#39;/&#39;, (c) =&gt; c.text(&#39;&lt;ok&gt;&#39;))");
    expect(html).not.toContain("mdx-component");
  });

  it("renders build-time highlighted CodeBlock HTML without escaping it", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "CodeBlock",
                props: {
                  lang: "ts",
                  filename: "worker.ts",
                  highlightedHtml:
                    '<pre class="shiki github-dark" tabindex="0"><code><span class="line"><span style="color:#79C0FF">const</span> app</span></code></pre>',
                },
                children: [{ type: "text", value: "const app = new Hono()" }],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain('class="hono-decks-code-highlight"');
    expect(html).toContain('<pre class="shiki github-dark" tabindex="0">');
    expect(html).toContain('<span style="color:#79C0FF">const</span>');
    expect(html).not.toContain("&lt;pre class=&quot;shiki");
  });

  it("renders the built-in EmbedFrame component with safe iframe defaults and fallback content", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "EmbedFrame",
                props: {
                  provider: "youtube",
                  src: "https://www.youtube.com/embed/dQw4w9WgXcQ",
                  fallbackHref: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                  title: "Demo video",
                  aspectRatio: "16 / 9",
                  allow: "fullscreen; picture-in-picture",
                },
                children: [{ type: "text", value: "Open video" }],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain('class="hono-decks-embed-frame"');
    expect(html).toContain('data-component="EmbedFrame"');
    expect(html).toContain('data-provider="youtube"');
    expect(html).toContain(":where(.hono-decks-embed-viewport){width:min(100%,72rem);overflow:hidden}");
    expect(html).not.toContain(".hono-decks-embed-viewport{width:min(100%,72rem);overflow:hidden;border:");
    expect(html).toContain('style="aspect-ratio:16 / 9"');
    expect(html).toContain('src="https://www.youtube.com/embed/dQw4w9WgXcQ"');
    expect(html).toContain('title="Demo video"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('referrerpolicy="strict-origin-when-cross-origin"');
    expect(html).toContain('sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"');
    expect(html).toContain('allow="fullscreen; picture-in-picture"');
    expect(html).toContain("allowfullscreen");
    expect(html).toContain('class="hono-decks-embed-print-fallback"');
    expect(html).toContain('class="hono-decks-embed-print-poster"');
    expect(html).toContain('src="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"');
    expect(html).toContain("@media print");
    expect(html).toContain(
      ".hono-decks-embed-viewport iframe,.hono-decks-tweet-embed iframe,.hono-decks-tweet-embed .twitter-tweet{display:none}",
    );
    expect(html).toContain(
      '<a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ" target="_blank" rel="noreferrer">Open video</a>',
    );
    expect(html).not.toContain("mdx-component");
  });

  it("renders the built-in SocialEmbed component as a script-free link fallback", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "SocialEmbed",
                props: {
                  href: "https://x.com/honojs/status/123",
                  provider: "x",
                  author: "@honojs",
                  label: "Open on X",
                },
                children: [{ type: "text", value: "Hono decks can keep SNS content link-first." }],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain('class="hono-decks-social-embed"');
    expect(html).toContain('data-component="SocialEmbed"');
    expect(html).toContain('data-provider="x"');
    expect(html).toContain('cite="https://x.com/honojs/status/123"');
    expect(html).toContain("Hono decks can keep SNS content link-first.");
    expect(html).toContain("@honojs");
    expect(html).toContain('<a href="https://x.com/honojs/status/123" target="_blank" rel="noreferrer">Open on X</a>');
    expect(html).not.toContain("platform.twitter.com/widgets.js");
    expect(html).not.toContain('data-component="TweetEmbed"');
    expect(html).not.toContain('<blockquote class="twitter-tweet"');
    expect(html).not.toContain("mdx-component");
  });

  it("renders the built-in TweetEmbed component with official embed markup", () => {
    const href = "https://x.com/honojs/status/1659577874821836801?s=20";
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "TweetEmbed",
                props: {
                  href,
                  label: "Open post on X",
                },
                children: [],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain('class="hono-decks-tweet-embed"');
    expect(html).toContain('data-component="TweetEmbed"');
    expect(html).toContain('class="twitter-tweet"');
    expect(html).toContain('data-dnt="true"');
    expect(html).toContain(`<a href="${href}" target="_blank" rel="noreferrer">Open post on X</a>`);
    expect(html).toContain('src="https://platform.twitter.com/widgets.js"');
    expect(html).toContain(`<a class="hono-decks-tweet-print-fallback" href="${href}">Open post on X</a>`);
    expect(html).toContain(".hono-decks-tweet-print-fallback{display:flex");
    expect(html).toContain("async");
    expect(html).not.toContain("mdx-component");
  });

  it("renders the built-in LinkCard component as a script-free link preview fallback", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "LinkCard",
                props: {
                  href: "https://hono.dev/docs/",
                  title: "Hono Docs",
                  description: "Read the Hono documentation.",
                  image: "https://hono.dev/og.png",
                  siteName: "Hono",
                },
                children: [{ type: "text", value: "Open Hono docs" }],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
    });

    expect(html).toContain('class="hono-decks-link-card"');
    expect(html).toContain('data-component="LinkCard"');
    expect(html).toContain('href="https://hono.dev/docs/"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noreferrer"');
    expect(html).toContain("Hono Docs");
    expect(html).toContain("Read the Hono documentation.");
    expect(html).toContain('src="https://hono.dev/og.png"');
    expect(html).toContain('alt="Hono Docs"');
    expect(html).toContain("grid-template-columns:minmax(9rem,32%) minmax(0,1fr)");
    expect(html).toContain("aspect-ratio:16/9");
    expect(html).not.toContain("@media(max-width:640px)");
    expect(html).not.toContain(".hono-decks-link-card-anchor{grid-template-columns:1fr}");
    expect(html).toContain('class="hono-decks-link-card-site"');
    expect(html).toContain("Hono");
    expect(html).toContain("Open Hono docs");
    expect(html).not.toContain("mdx-component");
  });

  it("marks client slide components as islands and loads the configured client entry", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "Counter",
                props: { label: "Clicks", client: true },
                children: [],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
      clientEntry: "/assets/slides.client.js",
      components: defineSlideComponents({
        Counter: {
          client: true,
          clientId: "Counter__deck1_abcd1234",
          component: (props) => jsx("button", { type: "button", children: String(props.label) }),
        },
      }),
    });

    expect(html).toContain('data-hono-decks-island="Counter__deck1_abcd1234"');
    expect(html).toContain('data-hono-decks-props="{&quot;label&quot;:&quot;Clicks&quot;}"');
    expect(html).toContain(
      '<script data-hono-decks-client-entry type="module" src="/assets/slides.client.js"></script>',
    );
    expect(html).toContain('<button type="button">Clicks</button>');
  });

  it("serializes JSON client island props without dropping nested values", () => {
    const html = renderCompiledDeckPage({
      deck: {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            nodes: [
              {
                type: "component",
                name: "Counter",
                props: {
                  label: "Clicks",
                  client: true,
                  values: [1, "two", true, null],
                  options: { step: 2, nested: { mode: "demo" } },
                  empty: null,
                },
                children: [],
              },
            ],
          },
        ],
      },
      mountPath: "/slides",
      components: defineSlideComponents({
        Counter: {
          client: true,
          clientId: "Counter__deck1_abcd1234",
          component: (props) => jsx("button", { type: "button", children: String(props.label) }),
        },
      }),
    });

    expect(html).toContain(
      'data-hono-decks-props="{&quot;label&quot;:&quot;Clicks&quot;,&quot;values&quot;:[1,&quot;two&quot;,true,null],&quot;options&quot;:{&quot;step&quot;:2,&quot;nested&quot;:{&quot;mode&quot;:&quot;demo&quot;}},&quot;empty&quot;:null}"',
    );
  });

  it("rejects non-JSON client island props with a clear component path", () => {
    class FancyValue {
      label = "fancy";
    }

    const invalidProps = [
      {
        prop: "onClick",
        value: () => "clicked",
        message:
          'Client island prop "Counter.onClick" must be JSON-serializable; functions cannot be passed to the client.',
      },
      {
        prop: "icon",
        value: jsx("span", { children: "!" }),
        message:
          'Client island prop "Counter.icon" must be JSON-serializable; JSX values cannot be passed to the client.',
      },
      {
        prop: "createdAt",
        value: new Date("2026-06-19T00:00:00.000Z"),
        message:
          'Client island prop "Counter.createdAt" must be JSON-serializable; Date values must be converted to strings.',
      },
      {
        prop: "state",
        value: new FancyValue(),
        message: 'Client island prop "Counter.state" must be JSON-serializable; class instances are not supported.',
      },
    ];

    for (const { prop, value, message } of invalidProps) {
      expect(() =>
        renderCompiledDeckPage({
          deck: {
            ...deck,
            slides: [
              {
                ...deck.slides[0],
                nodes: [
                  {
                    type: "component",
                    name: "Counter",
                    props: { label: "Clicks", client: true, [prop]: value },
                    children: [],
                  },
                ],
              },
            ],
          },
          mountPath: "/slides",
          components: defineSlideComponents({
            Counter: {
              client: true,
              clientId: "Counter__deck1_abcd1234",
              component: (props) => jsx("button", { type: "button", children: String(props.label) }),
            },
          }),
        }),
      ).toThrow(message);
    }
  });
});
