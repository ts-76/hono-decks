import { motionScript } from "../server/viewer-bundle.js";
import { escapeHtml } from "../shared/html";
import { navigationCommand } from "../shared/navigation-keys";
import { PRESENTATION_DESIGN_WIDTH, PRESENTATION_DESIGN_HEIGHT } from "./design";
import { documentNonceAttribute } from "../server/document";

export function renderDevRevisionScript(revision: string, nonce?: string): string {
  if (!/^[a-f0-9]{64}$/.test(revision)) return "";
  return `<script${documentNonceAttribute(nonce)}>
(() => {
  async function check() {
    try {
      if (!document.hidden) {
        const response = await fetch(location.href, {
          method: "HEAD", cache: "no-store", redirect: "error", headers: { "X-Decks-Revision": "1" }
        });
        const next = response.headers.get("X-Decks-Revision");
        if (response.status === 204 && next && next !== "${revision}") return location.reload();
      }
    } catch { /* The local server may be restarting. */ }
    setTimeout(check, 1200);
  }
  setTimeout(check, 1200);
})();
</script>`;
}

export function renderLiveReloadScript(eventsPath: string, nonce?: string): string {
  return `<script${documentNonceAttribute(nonce)}>
(() => {
  const events = new EventSource(${JSON.stringify(eventsPath)});
  const scriptNonce = document.currentScript?.nonce;
  let running = false;
  let pending = false;
  const selector = "[data-hono-decks-island],[data-hono-md-island]";
  const islandUpdaters = new WeakMap();
  const hydrators = new Set();
  window.__honoDecksLive = {
    register: (element, update, dispose) => islandUpdaters.set(element, { update, dispose }),
    registerHydrator: (hydrate) => hydrators.add(hydrate),
  };
  const clientSelector = "script[data-hono-decks-client-entry]";
  const clientText = async (url) => {
    if (!url) return "";
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("Client entry fetch failed");
    return response.text();
  };
  const domReady = document.readyState === "loading"
    ? new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve, { once: true }))
    : Promise.resolve();
  let clientSnapshot = domReady.then(() => clientText(document.querySelector(clientSelector)?.src)).catch(() => null);

  function signature(element, includeContext = true, includeProps = true) {
    const attributes = element.hasAttribute("data-hono-md-island")
      ? ["data-hono-md-island", "data-hono-md-hydrate", "data-hono-md-props"]
      : ["data-hono-decks-island", "data-hono-decks-props"];
    return JSON.stringify([attributes.map((name) => !includeProps && name.endsWith("-props") ? null : element.getAttribute(name)),
      includeContext ? element.closest("[data-hono-md-context]")?.getAttribute("data-hono-md-context") ?? null : null]);
  }

  async function update() {
    const response = await fetch(location.href, { cache: "no-store" });
    if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) throw new Error("Deck fetch failed");
    const next = new DOMParser().parseFromString(await response.text(), "text/html");
    const currentDeck = document.querySelector("[data-hono-decks-deck]");
    const nextDeck = next.querySelector("[data-hono-decks-deck]");
    const style = document.querySelector("[data-hono-decks-presentation-style]");
    const nextStyle = next.querySelector("[data-hono-decks-presentation-style]");
    const runtime = window.__honoDecksPresentationRuntime;
    if (!currentDeck || !nextDeck || !style || !nextStyle || !runtime?.refresh) throw new Error("Invalid deck document");
    const oldSlides = Array.from(currentDeck.querySelectorAll(".slide"));
    const newSlides = Array.from(nextDeck.querySelectorAll(".slide"));
    if (!newSlides.length) throw new Error("Empty deck");
    // Scripts parsed from fetched HTML are inert; reload so their behavior is not lost.
    if (currentDeck.querySelector("script") || nextDeck.querySelector("script")) throw new Error("Deck contains scripts");
    const collect = (slides) => slides.flatMap((slide, slideIndex) =>
      Array.from(slide.querySelectorAll(selector)).map((element, position) => ({ element, slideIndex, position })));
    const oldItems = collect(oldSlides);
    const newItems = collect(newSlides);
    const nextScript = next.querySelector(clientSelector);
    const fetchedClient = await clientText(nextScript?.getAttribute("src"));
    const previousClient = await clientSnapshot;
    if (previousClient === null) throw new Error("Initial client entry fetch failed");
    // Keep the loaded registry when the last island disappears; it can dispose
    // that island and initialize it again if it is reintroduced later.
    const nextClient = !nextScript && !newItems.length ? previousClient : fetchedClient;
    // A changed client bundle could contain new implementations for running islands.
    if (oldItems.length && previousClient !== nextClient) throw new Error("Client code changed");
    const needsEntry = !document.querySelector(clientSelector) && Boolean(nextScript);
    if (newItems.length && !nextScript) throw new Error("New islands require a client entry");
    if (!needsEntry && previousClient !== nextClient) throw new Error("Client code changed");

    const duplicateKeys = new Set([...oldItems, ...newItems].map((item) => signature(item.element, false)));
    for (const key of duplicateKeys) {
      const before = oldItems.filter((item) => signature(item.element, false) === key);
      const after = newItems.filter((item) => signature(item.element, false) === key);
      if (before.length <= 1 && after.length <= 1) continue;
      if (before.length !== after.length || before.some((item, index) =>
        item.slideIndex !== after[index].slideIndex || item.position !== after[index].position))
        throw new Error("Ambiguous duplicate islands");
    }
    const pairs = [];
    const remainingOld = new Set(oldItems);
    const remainingNew = new Set(newItems);
    function pair(oldItem, newItem) {
      remainingOld.delete(oldItem);
      remainingNew.delete(newItem);
      pairs.push([oldItem, newItem]);
    }
    // Exact matches can move between slides. Match only unique instances so
    // duplicate islands cannot accidentally inherit each other's state.
    for (const oldItem of oldItems) {
      const key = signature(oldItem.element, false);
      const oldMatches = Array.from(remainingOld).filter((item) => signature(item.element, false) === key);
      const newMatches = Array.from(remainingNew).filter((item) => signature(item.element, false) === key);
      if (oldMatches.length === 1 && newMatches.length === 1) pair(oldItem, newMatches[0]);
    }
    // Changed props can be reconciled if there is only one island of that type.
    for (const oldItem of Array.from(remainingOld)) {
      const key = signature(oldItem.element, false, false);
      const oldMatches = Array.from(remainingOld).filter((item) => signature(item.element, false, false) === key);
      const newMatches = Array.from(remainingNew).filter((item) => signature(item.element, false, false) === key);
      if (oldMatches.length === 1 && newMatches.length === 1 &&
          oldItem.slideIndex === newMatches[0].slideIndex && oldItem.position === newMatches[0].position)
        pair(oldItem, newMatches[0]);
    }
    // Existing duplicate instances remain safe only when their positions and
    // identity attributes are unchanged; ambiguous structural edits reload.
    for (const oldItem of Array.from(remainingOld)) {
      const newItem = Array.from(remainingNew).find((item) => item.slideIndex === oldItem.slideIndex && item.position === oldItem.position);
      if (newItem && signature(oldItem.element, false) === signature(newItem.element, false)) pair(oldItem, newItem);
    }
    for (const oldItem of remainingOld) {
      const key = signature(oldItem.element, false, false);
      if (Array.from(remainingNew).some((item) => signature(item.element, false, false) === key))
        throw new Error("Ambiguous island identity");
    }
    const removals = [];
    for (const oldItem of remainingOld) {
      const entry = islandUpdaters.get(oldItem.element);
      if (!entry?.dispose) throw new Error("Cannot safely dispose island");
      removals.push(entry.dispose);
    }
    const updates = [];
    let preserveSlides = false;
    for (const [oldItem, newItem] of pairs) {
      const before = oldItem.element;
      const after = newItem.element;
      const pendingMarkdown = before.hasAttribute("data-hono-md-island") && !before.hasAttribute("data-hono-md-mounted");
      if (pendingMarkdown) {
        if (oldSlides.length !== newSlides.length || oldItem.slideIndex !== newItem.slideIndex)
          throw new Error("Pending island moved between slides");
        preserveSlides = true;
      }
      if (signature(before, !pendingMarkdown) !== signature(after, !pendingMarkdown)) {
        const entry = islandUpdaters.get(before);
        if (!entry?.update || signature(before, false, false) !== signature(after, false, false))
          throw new Error("Island properties changed");
        const markdown = before.hasAttribute("data-hono-md-island");
        const propsAttribute = markdown ? "data-hono-md-props" : "data-hono-decks-props";
        const rawProps = after.getAttribute(propsAttribute) || "{}";
        const props = JSON.parse(rawProps);
        const context = markdown ? JSON.parse(after.closest("[data-hono-md-context]")?.getAttribute("data-hono-md-context") || "{}") : undefined;
        updates.push([before, entry.update, propsAttribute, rawProps, markdown ? { props, context } : props]);
      }
    }
    for (const dispose of removals) dispose();
    for (const [oldItem, newItem] of pairs) newItem.element.replaceWith(oldItem.element);
    if (preserveSlides) {
      for (let i = 0; i < oldSlides.length; i++) {
        const oldSlide = oldSlides[i];
        const newSlide = newSlides[i];
        for (const attribute of Array.from(oldSlide.attributes)) oldSlide.removeAttribute(attribute.name);
        for (const attribute of Array.from(newSlide.attributes)) oldSlide.setAttribute(attribute.name, attribute.value);
        oldSlide.replaceChildren(...newSlide.childNodes);
        newSlide.replaceWith(oldSlide);
      }
    }
    currentDeck.replaceChildren(...nextDeck.childNodes);
    for (const [island, update, propsAttribute, rawProps, value] of updates) {
      island.setAttribute(propsAttribute, rawProps);
      update(value);
    }
    style.textContent = nextStyle.textContent;
    document.title = next.title;
    clientSnapshot = Promise.resolve(nextClient);
    runtime.refresh();
    if (remainingNew.size) {
      if (needsEntry) {
        const url = new URL(nextScript.getAttribute("src"), location.href);
        if (url.origin !== location.origin) throw new Error("Cross-origin client entry");
        url.searchParams.set("hono-decks-update", String(Date.now()));
        const script = document.createElement("script");
        script.type = "module";
        script.setAttribute("data-hono-decks-client-entry", "");
        if (scriptNonce) script.nonce = scriptNonce;
        script.src = url.href;
        await new Promise((resolve, reject) => {
          script.onload = resolve;
          script.onerror = () => reject(new Error("Client entry failed"));
          document.body.appendChild(script);
        });
      } else {
        for (const hydrate of hydrators) hydrate();
      }
      for (const item of remainingNew) {
        const element = item.element;
        if (!element.hasAttribute("data-hono-decks-live-mounted") && !element.hasAttribute("data-hono-md-scheduled"))
          throw new Error("New island did not initialize");
      }
    }
  }

  async function onUpdate() {
    if (running) { pending = true; return; }
    running = true;
    try {
      do { pending = false; await update(); } while (pending);
    } catch (error) { console.warn("[hono-decks] Live update failed; reloading", error); location.reload(); }
    finally { running = false; }
  }
  events.addEventListener("deck:updated", onUpdate);
})();
</script>`;
}

export function renderClientEntryScript(clientEntry: string, nonce?: string): string {
  return `<script data-hono-decks-client-entry type="module" src="${escapeHtml(clientEntry)}"${documentNonceAttribute(nonce)}></script>`;
}

export function renderPresentationScript(nonce?: string): string {
  return `<script${documentNonceAttribute(nonce)}>
(() => {
  let slides = Array.from(document.querySelectorAll(".slide"));
  const stage = document.querySelector("[data-hono-decks-stage]");
  const deck = document.querySelector("[data-hono-decks-deck]");
  const DESIGN_WIDTH = ${PRESENTATION_DESIGN_WIDTH};
  const DESIGN_HEIGHT = ${PRESENTATION_DESIGN_HEIGHT};
  let index = 0;
  let previousIndex = 0;
  let stepIndex = 0;
  let stepCount = 0;
  let isTransitioning = false;
  let pendingNavigation = null;
  let transitionToken = 0;
  let touchStart = null;

  // Keep decoded next-slide resources in the browser cache, without mounting embeds.
  let preparedImages = new WeakMap();
  let preparedSlides = new WeakSet();
  const backgroundImages = new Map();

  function prepareSlideAssets(slide) {
    if (!slide || preparedSlides.has(slide)) return;
    preparedSlides.add(slide);
    slide.querySelectorAll("img").forEach((image) => {
      const signature = [image.src, image.srcset, image.sizes].join("|");
      if (preparedImages.get(image) === signature) return;
      preparedImages.set(image, signature);
      image.loading = "eager";
      if (typeof image.decode === "function") {
        image.decode().catch(() => { preparedImages.delete(image); preparedSlides.delete(slide); });
      }
    });
    const elements = [slide, ...slide.querySelectorAll("*")];
    elements.forEach((element) => {
      const background = getComputedStyle(element).backgroundImage;
      for (const match of background.matchAll(/url\\((?:"([^"]*)"|'([^']*)'|([^)]*))\\)/g)) {
        const url = match[1] ?? match[2] ?? match[3]?.trim();
        if (!url || backgroundImages.has(url)) continue;
        const image = new Image();
        image.src = url;
        backgroundImages.set(url, image);
        if (backgroundImages.size > 8) backgroundImages.delete(backgroundImages.keys().next().value);
        if (typeof image.decode === "function") image.decode().catch(() => {
          if (backgroundImages.get(url) === image) backgroundImages.delete(url);
          preparedSlides.delete(slide);
        });
      }
    });
  }

  let assetPreparationToken = 0;
  function prepareNextSlide() {
    const token = ++assetPreparationToken;
    const prepare = () => {
      if (token !== assetPreparationToken || navigator.connection?.saveData) return;
      prepareSlideAssets(slides[index + 1]);
    };
    if (typeof requestIdleCallback === "function") requestIdleCallback(prepare, { timeout: 500 });
    else setTimeout(prepare, 0);
  }

  function fitDeck() {
    if (!(stage instanceof HTMLElement) || !(deck instanceof HTMLElement)) return;
    const bounds = stage.getBoundingClientRect();
    // The iframe rounds its CSS dimensions independently. Cover only that rounding
    // error (at most one pixel per edge), and contain genuinely different ratios.
    const scaleX = bounds.width / DESIGN_WIDTH;
    const scaleY = bounds.height / DESIGN_HEIGHT;
    const nearWidescreen = Math.abs(bounds.width - scaleY * DESIGN_WIDTH) <= 2;
    const scale = nearWidescreen ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);
    // Center in transform space. Grid centering can snap a half-pixel origin
    // to a whole CSS pixel before the canvas scale is applied.
    const x = (bounds.width - DESIGN_WIDTH * scale) / 2;
    const y = (bounds.height - DESIGN_HEIGHT * scale) / 2;
    deck.style.setProperty("--hono-decks-fit", "translate(" + x + "px," + y + "px) scale(" + scale + ")");
    // Adjacent transformed layers can expose the stage at fractional pixel edges.
    // Overlap by one physical pixel, independent of canvas scale and display DPR.
    if (scale > 0) {
      deck.style.setProperty("--hono-decks-transition-overlap", (1 / (scale * (window.devicePixelRatio || 1))) + "px");
    }
  }

  const listeners = new Set();
  let playbackTimer = null;
  function atEnd() {
    return index >= slides.length - 1 && stepIndex >= stepCount;
  }
  function getSnapshot() {
    return {
      index, stepIndex, stepCount, slideCount: slides.length,
      title: slides[index]?.getAttribute("aria-label") ?? "",
      isPlaying: playbackTimer !== null,
    };
  }
  function notify() {
    for (const listener of listeners) listener();
  }
  function pause() {
    if (playbackTimer === null) return;
    window.clearInterval(playbackTimer);
    playbackTimer = null;
    notify();
  }
  function play(intervalMs = 5000) {
    if (!Number.isSafeInteger(intervalMs) || intervalMs < 1000 || intervalMs > 2147483647) return;
    if (atEnd() || document.hidden || document.body.hasAttribute("data-overview-mode")) return;
    if (playbackTimer !== null) window.clearInterval(playbackTimer);
    playbackTimer = window.setInterval(() => {
      if (document.hidden || atEnd()) return pause();
      if (!isTransitioning) next();
    }, intervalMs);
    notify();
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  window.addEventListener("pagehide", pause);
  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
  function publishState() {
    // Only pagination crosses the frame boundary. Titles and playback stay local.
    const state = { type: "hono-decks:state", index, stepIndex, stepCount, slideCount: slides.length };
    writePaginationState();
    prepareNextSlide();
    if (atEnd() && playbackTimer !== null) pause();
    else notify();
    if (window.parent !== window) window.parent.postMessage(state, "*");
    if (window.opener && window.opener !== window) window.opener.postMessage(state, window.location.origin);
  }

  function readInitialState() {
    const params = new URLSearchParams(window.location.search);
    const slide = Number(params.get("slide"));
    const step = Number(params.get("step"));
    const initialIndex = Number.isInteger(slide) ? Math.max(0, Math.min(slides.length - 1, slide - 1)) : 0;
    const initialStepIndex = Number.isInteger(step) ? Math.max(0, step) : 0;
    return { index: initialIndex, stepIndex: initialStepIndex };
  }

  function writePaginationState() {
    const url = new URL(window.location.href);
    const params = url.searchParams;
    params.set("slide", String(index + 1));
    params.set("step", String(stepIndex));
    window.history.replaceState(null, "", url);
  }

  // Fires and stepped code blocks share one click sequence, in source order.
  function slideFires(slide) {
    return Array.from(slide?.querySelectorAll("[data-hono-decks-fire],[data-hono-decks-code-steps]") ?? []);
  }

  function readCodeSteps(element) {
    try {
      const steps = JSON.parse(element.getAttribute("data-hono-decks-code-steps"));
      return Array.isArray(steps) ? steps : [];
    } catch { return []; }
  }

  function showCodeStep(code, steps, step) {
    const lines = steps[Math.max(0, Math.min(steps.length - 1, step))];
    code.querySelectorAll(".line").forEach((line, lineIndex) => {
      line.toggleAttribute("data-code-dimmed", Array.isArray(lines) && !lines.includes(lineIndex + 1));
    });
  }

  function fireSchedule(slide) {
    let cursor = 0;
    const code = [];
    const positions = new Map();
    const entries = slideFires(slide).flatMap((fire) => {
      if (fire.hasAttribute("data-hono-decks-code-steps")) {
        const steps = readCodeSteps(fire);
        // Lines start moving only after the fire around the block has revealed it.
        const start = Math.max(cursor, positions.get(fire.closest("[data-hono-decks-fire]")) ?? 0);
        code.push({ element: fire, steps, start });
        // Like an absolute fire, a block revealed at a later absolute step leaves the sequence alone.
        if (start === cursor) cursor += Math.max(0, steps.length - 1);
        return [];
      }
      const rawAt = fire.getAttribute("data-fire-at");
      let position;
      if (rawAt !== null && /^[0-9]+$/.test(rawAt)) {
        position = Number(rawAt);
      } else {
        const offset = rawAt !== null && /^[+-][0-9]+$/.test(rawAt) ? Number(rawAt) : 1;
        cursor += offset;
        position = cursor;
      }
      positions.set(fire, position);
      return [{ fire, position }];
    });
    const lastSteps = [
      ...entries.map(({ position }) => position),
      ...code.map(({ start, steps }) => start + steps.length - 1),
    ];
    return { entries, code, stepCount: Math.max(0, ...lastSteps) };
  }

  function fireCountForSlide(slideIndex) {
    return fireSchedule(slides[slideIndex]).stepCount;
  }

  function setFiresVisible(fires, visible) {
    fires.forEach((fire) => {
      fire.toggleAttribute("data-fire-hidden", !visible);
      fire.setAttribute("aria-hidden", visible ? "false" : "true");
    });
  }

  function updateFires(nextStepIndex) {
    const schedule = fireSchedule(slides[index]);
    stepCount = schedule.stepCount;
    stepIndex = Math.max(0, Math.min(stepCount, nextStepIndex));
    schedule.entries.forEach(({ fire, position }) => {
      const visible = position <= stepIndex;
      fire.toggleAttribute("data-fire-hidden", !visible);
      fire.setAttribute("aria-hidden", visible ? "false" : "true");
    });
    schedule.code.forEach(({ element, steps, start }) => showCodeStep(element, steps, stepIndex - start));
  }

${motionScript}
  const { activeTransitionTiming, setSlideState, transitionForSlide, transitionDurationMs, prefersReducedMotion } = slideMotion;
  function queueNavigation(targetIndex, nextStepIndex = 0) {
    pendingNavigation = {
      targetIndex: Math.max(0, Math.min(slides.length - 1, targetIndex)),
      nextStepIndex,
    };
  }

  function drainPendingNavigation() {
    const pending = pendingNavigation;
    pendingNavigation = null;
    if (pending) show(pending.targetIndex, pending.nextStepIndex);
  }

  function applyInstantSlideChange(targetIndex, nextStepIndex = 0, direction) {
    previousIndex = index;
    index = Math.max(0, Math.min(slides.length - 1, targetIndex));
    slides.forEach((slide, slideIndex) => {
      setSlideState(slide, slideIndex === index ? "active" : "inactive", slideIndex === index ? direction : undefined);
    });
    updateFires(nextStepIndex);
    publishState();
  }

  function finishSlideTransition(outgoing, incoming, direction) {
    setSlideState(outgoing, "inactive");
    setSlideState(incoming, "active", direction);
    isTransitioning = false;
    drainPendingNavigation();
  }

  function isTransitionEndEvent(event, slide) {
    return event.target === slide && (event.propertyName === "opacity" || event.propertyName === "transform" || event.propertyName === "all");
  }

  function waitForSlideTransition(outgoing, incoming, direction, token) {
    let finished = false;
    const watchedSlides = [outgoing, incoming].filter(Boolean);
    const expectedDuration = Math.max(transitionDurationMs(outgoing), transitionDurationMs(incoming));
    const startedAt = performance.now();
    function cleanup() {
      watchedSlides.forEach((slide) => {
        slide.removeEventListener("transitionend", onTransitionEnd);
        slide.removeEventListener("transitioncancel", onTransitionEnd);
      });
      window.clearTimeout(timeout);
    }
    function finish() {
      if (finished || token !== transitionToken) return;
      finished = true;
      cleanup();
      finishSlideTransition(outgoing, incoming, direction);
    }
    function onTransitionEnd(event) {
      if (!watchedSlides.some((slide) => isTransitionEndEvent(event, slide))) return;
      const elapsed = performance.now() - startedAt;
      if (elapsed >= Math.max(expectedDuration - 20, 0)) finish();
    }
    watchedSlides.forEach((slide) => {
      slide.addEventListener("transitionend", onTransitionEnd);
      slide.addEventListener("transitioncancel", onTransitionEnd);
    });
    const timeout = window.setTimeout(finish, expectedDuration + 80);
  }

  function show(nextIndex, nextStepIndex = 0) {
    const targetIndex = Math.max(0, Math.min(slides.length - 1, nextIndex));
    const direction = targetIndex >= index ? "forward" : "backward";
    if (document.body.hasAttribute("data-overview-mode") || targetIndex === index) {
      applyInstantSlideChange(targetIndex, nextStepIndex, direction);
      return;
    }
    if (isTransitioning) {
      queueNavigation(targetIndex, nextStepIndex);
      return;
    }

    const outgoing = slides[index];
    const incoming = slides[targetIndex];
    prepareSlideAssets(incoming);
    const transition = transitionForSlide(incoming);
    const timing = activeTransitionTiming(incoming);
    if (transition === "none" || prefersReducedMotion()) {
      applyInstantSlideChange(targetIndex, nextStepIndex, direction);
      return;
    }

    if (transition === "view-transition" && typeof document.startViewTransition === "function") {
      isTransitioning = true;
      const viewTransition = document.startViewTransition(() => {
        applyInstantSlideChange(targetIndex, nextStepIndex, direction);
      });
      Promise.resolve(viewTransition.finished).finally(() => {
        isTransitioning = false;
        drainPendingNavigation();
      });
      return;
    }

    isTransitioning = true;
    const token = ++transitionToken;
    previousIndex = index;
    index = targetIndex;
    slides.forEach((slide) => {
      if (slide !== outgoing && slide !== incoming) setSlideState(slide, "inactive");
    });
    setSlideState(outgoing, "active", direction, transition, timing);
    setSlideState(incoming, "entering", direction, transition, timing);
    updateFires(nextStepIndex);
    publishState();
    // Commit the incoming slide's entering style before applying its final state.
    // A previously display:none slide otherwise skips its CSS transition entirely.
    incoming.getBoundingClientRect();
    requestAnimationFrame(() => {
      if (token !== transitionToken) return;
      setSlideState(outgoing, "leaving", direction, transition, timing);
      setSlideState(incoming, "active", direction, transition, timing);
      waitForSlideTransition(outgoing, incoming, direction, token);
    });
  }

  function next() {
    if (atEnd()) return;
    if (isTransitioning) {
      queueNavigation(index + 1, 0);
      return;
    }
    if (stepIndex < stepCount) {
      updateFires(stepIndex + 1);
      publishState();
      return;
    }
    show(index + 1, 0);
  }

  function previous() {
    if (isTransitioning) {
      const targetIndex = Math.max(0, index - 1);
      queueNavigation(targetIndex, fireCountForSlide(targetIndex));
      return;
    }
    if (stepIndex > 0) {
      updateFires(stepIndex - 1);
      publishState();
      return;
    }
    if (index > 0) {
      const previousIndex = index - 1;
      show(previousIndex, fireCountForSlide(previousIndex));
      return;
    }
    show(0, 0);
  }

  function toggleOverview() {
    const enabled = document.body.toggleAttribute("data-overview-mode");
    transitionToken += 1;
    isTransitioning = false;
    pendingNavigation = null;
    slides.forEach((slide) => {
      slide.hidden = false;
      slide.setAttribute("data-slide-state", "active");
      slide.removeAttribute("data-slide-direction");
      slide.removeAttribute("data-active-transition");
    });
    setFiresVisible(Array.from(document.querySelectorAll("[data-hono-decks-fire]")), enabled);
    if (!enabled) show(index);
  }

  function togglePresenter() {
    const enabled = document.body.toggleAttribute("data-presenter-mode");
    document.querySelectorAll(".speaker-notes").forEach((note) => { note.hidden = !enabled; });
  }

  function handleCommand(action, commandIndex, commandStepIndex) {
    if (["previous", "next", "goTo", "overview"].includes(action)) pause();
    if (action === "previous") previous();
    if (action === "next") next();
    if (action === "goTo" && Number.isInteger(commandIndex)) {
      show(commandIndex, Number.isInteger(commandStepIndex) ? commandStepIndex : 0);
    }
    if (action === "fullscreen") void toggleFullscreen();
    if (action === "presenter") togglePresenter();
    if (action === "overview") toggleOverview();
  }

  function isInteractiveTouchTarget(target) {
    return target instanceof Element && Boolean(target.closest("a,button,input,select,textarea,[contenteditable],[role='button']"));
  }

  function handleTouchStart(event) {
    if (event.touches.length !== 1 || isInteractiveTouchTarget(event.target)) {
      touchStart = null;
      return;
    }
    const touch = event.touches[0];
    touchStart = { x: touch.clientX, y: touch.clientY };
  }

  function handleTouchEnd(event) {
    if (!touchStart || event.changedTouches.length !== 1) {
      touchStart = null;
      return;
    }
    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - touchStart.x;
    const deltaY = touch.clientY - touchStart.y;
    touchStart = null;
    const threshold = Math.max(48, window.innerWidth * 0.08);
    if (Math.abs(deltaX) < threshold || Math.abs(deltaX) <= Math.abs(deltaY) * 1.25) return;
    handleCommand(deltaX < 0 ? "next" : "previous");
  }

  async function toggleFullscreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen?.();
      return;
    }
    await document.documentElement.requestFullscreen?.();
  }

  const boundSlides = new WeakSet();
  function bindSlideClicks() {
    slides.forEach((slide) => {
      if (boundSlides.has(slide)) return;
      boundSlides.add(slide);
      slide.addEventListener("click", () => {
        if (!document.body.hasAttribute("data-overview-mode")) return;
        document.body.removeAttribute("data-overview-mode");
        show(slides.indexOf(slide));
      });
    });
  }

  function refresh() {
    pause();
    preparedImages = new WeakMap();
    preparedSlides = new WeakSet();
    backgroundImages.clear();
    transitionToken += 1;
    isTransitioning = false;
    pendingNavigation = null;
    slides = Array.from(deck?.querySelectorAll(".slide") ?? []);
    bindSlideClicks();
    if (document.body.hasAttribute("data-overview-mode")) {
      slides.forEach((slide) => { slide.hidden = false; slide.setAttribute("data-slide-state", "active"); });
      setFiresVisible(Array.from(deck?.querySelectorAll("[data-hono-decks-fire]") ?? []), true);
      index = Math.max(0, Math.min(slides.length - 1, index));
      stepCount = fireCountForSlide(index);
      stepIndex = Math.max(0, Math.min(stepCount, stepIndex));
      publishState();
    } else {
      applyInstantSlideChange(index, stepIndex);
    }
    document.querySelectorAll(".speaker-notes").forEach((note) => {
      note.hidden = !document.body.hasAttribute("data-presenter-mode");
    });
    fitDeck();
  }
  bindSlideClicks();

  const navigationCommand = ${navigationCommand.toString()};
  let lastViewerActivity = 0;
  function forwardViewerActivity() {
    const now = Date.now();
    if (now - lastViewerActivity < 100) return;
    try {
      if (!window.frameElement?.closest("[data-hono-decks-viewer]")) return;
      lastViewerActivity = now;
      window.parent.postMessage({ type: "hono-decks:activity", pointer: true }, window.location.origin);
    } catch {}
  }
  document.addEventListener("pointermove", forwardViewerActivity, { passive: true });
  document.addEventListener("touchstart", forwardViewerActivity, { passive: true });

  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented) return;
    const target = event.target;
    let viewerFrame = false;
    try { viewerFrame = window.frameElement?.closest("[data-hono-decks-viewer]") != null; } catch {}
    if (viewerFrame) {
      window.parent.postMessage({ type: "hono-decks:activity" }, window.location.origin);
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input,textarea,select,[role=textbox]"))) return;
      if (target instanceof HTMLElement && target.closest("button,a[href],[role=button],[role=slider]") && event.key === " ") return;
      if ((!event.metaKey && !event.ctrlKey && !event.altKey && (/^[0-9]$/.test(event.key) || ["ArrowRight", "ArrowLeft", " ", "PageDown", "PageUp", "Home", "End", "Enter", "Escape", "f", "o", "t", "?"].includes(event.key)))) {
        event.preventDefault();
        window.parent.postMessage({ type: "hono-decks:key", key: event.key, shiftKey: event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey, altKey: event.altKey }, window.location.origin);
      }
      // The viewer handles navigation; the presenter-notes toggle stays inside the slide document.
      if (event.key !== "p") return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input,textarea,select,button,a[href],[role=textbox],[role=button],[role=slider]"))) return;
    // The overview is a scrolling page, so its native scroll keys keep working.
    const scrolls = document.body.hasAttribute("data-overview-mode") && ["PageDown", "PageUp", "Home", "End"].includes(event.key);
    const navigation = scrolls ? null : navigationCommand(event.key, event.shiftKey);
    if (navigation) event.preventDefault();
    if (navigation === "next") handleCommand("next");
    if (navigation === "previous") handleCommand("previous");
    if (navigation === "first") handleCommand("goTo", 0);
    if (navigation === "last") handleCommand("goTo", slides.length - 1);
    if (event.key === "f") handleCommand("fullscreen");
    if (event.key === "p") handleCommand("presenter");
    if (event.key === "o") handleCommand("overview");
  });
  document.addEventListener("touchstart", handleTouchStart, { passive: true });
  document.addEventListener("touchend", handleTouchEnd, { passive: true });
  document.addEventListener("touchcancel", () => { touchStart = null; }, { passive: true });

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (!message || message.type !== "hono-decks:command") return;
    handleCommand(message.action, message.index, message.stepIndex);
  });

  window.__honoDecksPresentationRuntime = { command: handleCommand, refresh, getSnapshot, subscribe, play, pause };

  window.addEventListener("resize", fitDeck);
  if (typeof ResizeObserver !== "undefined" && stage instanceof HTMLElement) {
    new ResizeObserver(fitDeck).observe(stage);
  }
  fitDeck();
  const initialState = readInitialState();
  applyInstantSlideChange(initialState.index, initialState.stepIndex);
})();
</script>`;
}
