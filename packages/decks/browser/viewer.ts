import { createViewerState, type Snapshot } from "./state";
interface Controller {
  handleKeydown(event: KeyboardEvent): void;
  unlockViewerOrientation(): void;
  dispose(): void;
}
interface Runtime {
  controllers: Map<Element, Controller>;
  globalInitialized: boolean;
}
declare global {
  interface Window {
    __honoDecksViewerRuntime?: Runtime;
    __honoDecksPresentationRuntime?: { command(this: void, action: string, index?: number): void };
  }
}
const roots = Array.from(document.querySelectorAll<HTMLElement>("[data-hono-decks-viewer]"));
const runtime: Runtime = (window.__honoDecksViewerRuntime ??= {
  controllers: new Map<Element, Controller>(),
  globalInitialized: false,
});
const controllers = runtime.controllers;

for (const root of roots) initialize(root);
function initialize(root: HTMLElement) {
  if (root.hasAttribute("data-hono-decks-initialized")) return;
  root.setAttribute("data-hono-decks-initialized", "true");

  const viewport = root.querySelector<HTMLElement>("[data-viewer-viewport]");
  const iframe = root.querySelector("iframe");
  const frameOrigin = iframe?.src ? new URL(iframe.src, window.location.href).origin : window.location.origin;
  const position = root.querySelector<HTMLElement>("[data-slide-position]");
  const viewerLinks = Array.from(root.querySelectorAll("[data-hono-decks-viewer-link]"));
  const overviewLinks = Array.from(root.querySelectorAll("[data-hono-decks-overview-link]"));
  const panel = root.querySelector<HTMLElement>("[data-hono-decks-toc-panel]");
  const tocButton = root.querySelector<HTMLElement>("[data-action='toc']");
  const help = root.querySelector<HTMLDialogElement>("[data-hono-decks-help]");
  const pendingOutput = root.querySelector<HTMLElement>("[data-hono-decks-pending-number]");
  const overviewPath = root.getAttribute("data-hono-decks-overview-path");
  const printPath = root.getAttribute("data-hono-decks-print-path") || "";
  const autoHideDelay = Number(root.getAttribute("data-hono-decks-autohide"));
  let pending = "",
    hideTimer: number | undefined,
    tocRestoreFocus: HTMLElement | null = null,
    helpRestoreFocus: HTMLElement | null = null,
    pointerOverStage = false;
  const state = createViewerState(renderState);
  const events = new AbortController();

  const positionText = position?.querySelector(".hono-decks-progress-text") ?? position;

  function writeProgress(index: number, slideCount = 0) {
    if (!position || !Number.isInteger(index)) return;
    const total =
      Number.isInteger(slideCount) && slideCount > 0 ? slideCount : Number(position.getAttribute("aria-valuemax")) || 1;
    const current = Math.min(Math.max(index + 1, 1), total);
    position.setAttribute("aria-valuenow", String(current));
    position.setAttribute("aria-valuemax", String(total));
    position.setAttribute(
      "aria-valuetext",
      (root.getAttribute("data-hono-decks-slide-position-template") || "Slide {current} of {total}")
        .replaceAll("{current}", String(current))
        .replaceAll("{total}", String(total)),
    );
    position.style.setProperty("--hono-decks-progress", String(current / total));
    if (positionText)
      positionText.textContent = (root.getAttribute("data-hono-decks-progress-text-template") || "{current} / {total}")
        .replaceAll("{current}", String(current))
        .replaceAll("{total}", String(total));
  }

  if (position && viewport) viewport.append(position);
  writeProgress(0);

  /** Every navigation the viewer's user makes goes through here; live-sync positions do not. */
  function sendCommand(action: string, index?: number) {
    root.dispatchEvent(new CustomEvent("hono-decks:navigate", { bubbles: true }));
    const target = iframe?.contentWindow;
    try {
      const command = target?.__honoDecksPresentationRuntime?.command;
      if (typeof command === "function") {
        command(action, index);
        return;
      }
    } catch {
      // Cross-origin frames cannot expose their runtime. Use postMessage below.
    }
    target?.postMessage({ type: "hono-decks:command", action, index }, frameOrigin);
  }

  function isPortraitMobile() {
    return window.matchMedia("(orientation: portrait) and (pointer: coarse)").matches;
  }

  async function lockViewerLandscape() {
    const orientation = window.screen?.orientation as ScreenOrientation & {
      lock?: (mode: "landscape") => Promise<void>;
    };
    if (!orientation || typeof orientation.lock !== "function") return;
    try {
      await orientation.lock("landscape");
    } catch {
      // Orientation locking is optional; fullscreen remains available when unsupported.
    }
  }

  function unlockViewerOrientation() {
    const orientation = window.screen?.orientation as ScreenOrientation & {
      lock?: (mode: "landscape") => Promise<void>;
    };
    if (!orientation || typeof orientation.unlock !== "function") return;
    orientation.unlock();
  }

  async function toggleViewerFullscreen() {
    if (document.fullscreenElement) {
      unlockViewerOrientation();
      await document.exitFullscreen?.();
      return;
    }
    await root.requestFullscreen?.();
    if (document.fullscreenElement && isPortraitMobile()) await lockViewerLandscape();
  }

  function writeViewerPaginationState(message: Snapshot) {
    if (!Number.isInteger(message.index)) return;
    const url = new URL(window.location.href);
    const params = url.searchParams;
    params.set("slide", String(message.index + 1));
    params.set("step", String(Number.isInteger(message.stepIndex) ? message.stepIndex : 0));
    window.history.replaceState(null, "", url);
    for (const link of viewerLinks) {
      const href = link.getAttribute("href");
      if (!href) continue;
      const viewerUrl = new URL(href, window.location.href);
      viewerUrl.searchParams.set("slide", params.get("slide")!);
      viewerUrl.searchParams.set("step", params.get("step")!);
      link.setAttribute("href", viewerUrl.href);
    }
    for (const link of overviewLinks) {
      const href = link.getAttribute("href");
      if (!href) continue;
      const overviewUrl = new URL(href, window.location.href);
      overviewUrl.searchParams.set("slide", params.get("slide")!);
      link.setAttribute("href", overviewUrl.pathname + overviewUrl.search);
    }
  }

  function handleMessage(event: MessageEvent) {
    if (event.source !== iframe?.contentWindow) return;
    if (event.origin !== frameOrigin) return;
    const message = event.data;
    if (!message) return;
    if (message.type === "hono-decks:activity") {
      if (message.pointer) pointerOverStage = true;
      activity();
      return;
    }
    if (message.type === "hono-decks:key") {
      if (document.activeElement !== iframe) return;
      handleKeydown({ ...message, target: iframe, preventDefault() {} });
      return;
    }
    if (message.type !== "hono-decks:state") return;
    state.sync(message);
  }
  function renderState(message: Snapshot) {
    const currentIndex = message.index;
    root.querySelectorAll("[data-hono-decks-toc] [data-slide-index]").forEach((button) => {
      if (Number(button.getAttribute("data-slide-index")) === currentIndex) {
        button.setAttribute("aria-current", "true");
        if (panel && !panel.hidden && panel.contains(button)) button.scrollIntoView({ block: "nearest" });
      } else button.removeAttribute("aria-current");
    });
    writeViewerPaginationState(message);
    root.setAttribute("data-step-index", String(message.stepIndex ?? 0));
    root.setAttribute("data-step-count", String(message.stepCount ?? 0));
    writeProgress(message.index, message.slideCount);
  }

  function activity() {
    root.removeAttribute("data-hono-decks-controls-hidden");
    clearTimeout(hideTimer);
    if (!autoHideDelay || !pointerOverStage) return;
    hideTimer = setTimeout(() => {
      const controls = root.querySelector("[data-hono-decks-viewer-controls]");
      if (
        pointerOverStage &&
        (!panel || panel.hidden) &&
        !help?.open &&
        !controls?.matches(":focus-within") &&
        !root.querySelector(".hono-decks-mobile-navigation:focus") &&
        !document.querySelector(".hono-decks-live:focus-within")
      )
        root.setAttribute("data-hono-decks-controls-hidden", "true");
    }, autoHideDelay);
  }
  function toggleToc(open = panel?.hidden) {
    if (!panel) return;
    if (open) {
      tocRestoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      panel.hidden = false;
      tocButton?.setAttribute("aria-expanded", "true");
      (
        panel.querySelector<HTMLElement>("[aria-current]") ?? panel.querySelector<HTMLElement>("[data-action='goTo']")
      )?.focus();
    } else {
      panel.hidden = true;
      tocButton?.setAttribute("aria-expanded", "false");
      tocRestoreFocus?.focus();
    }
    activity();
  }
  function handleKeydown(event: KeyboardEvent) {
    const { index: currentIndex, slideCount } = state.getSnapshot();
    activity();
    if (event.defaultPrevented || help?.open) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "p" && printPath) {
      event.preventDefault();
      const printUrl = new URL(printPath, window.location.href);
      printUrl.searchParams.set("autoprint", "1");
      window.location.assign(printUrl);
      return;
    }
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || target.closest("input,textarea,select,[role=textbox]"))
    )
      return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.shiftKey && event.key !== " " && event.key !== "?") return;
    if (
      target instanceof HTMLElement &&
      target.closest("button,a[href],[role=button],[role=slider]") &&
      event.key === " "
    )
      return;
    if (event.key === "Escape") {
      if (panel && !panel.hidden) toggleToc(false);
      pending = "";
      if (pendingOutput) pendingOutput.textContent = "";
      return;
    }
    if (/^[0-9]$/.test(event.key)) {
      pending = (pending + event.key).slice(-6);
      if (pendingOutput) pendingOutput.textContent = pending;
      event.preventDefault();
      return;
    }
    if (event.key === "Enter" && pending) {
      sendCommand("goTo", Math.min(Math.max(Number(pending) - 1, 0), slideCount - 1));
      pending = "";
      if (pendingOutput) pendingOutput.textContent = "";
      event.preventDefault();
      return;
    }
    if (["ArrowRight", "ArrowLeft", " ", "PageDown", "PageUp", "Home", "End"].includes(event.key))
      event.preventDefault();
    if (event.key === "ArrowRight" || event.key === "PageDown" || (event.key === " " && !event.shiftKey))
      sendCommand("next");
    if (event.key === "ArrowLeft" || event.key === "PageUp" || (event.key === " " && event.shiftKey))
      sendCommand("previous");
    if (event.key === "Home") sendCommand("goTo", 0);
    if (event.key === "End") sendCommand("goTo", slideCount - 1);
    if (event.key === "f") void toggleViewerFullscreen();
    if (event.key === "t" && panel) toggleToc();
    if (event.key === "o" && overviewPath) {
      const url = new URL(overviewPath, window.location.href);
      url.searchParams.set("slide", String(currentIndex + 1));
      window.location.assign(url);
    }
    if (event.key === "?" && help) {
      helpRestoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      help.showModal();
    }
  }
  viewport?.addEventListener(
    "pointerenter",
    () => {
      pointerOverStage = true;
      activity();
    },
    { signal: events.signal },
  );
  viewport?.addEventListener(
    "pointerleave",
    () => {
      pointerOverStage = false;
      activity();
    },
    { signal: events.signal },
  );
  root.addEventListener("pointermove", activity, { signal: events.signal });
  root.addEventListener("touchstart", activity, { passive: true, signal: events.signal });
  root.addEventListener("focusin", activity, { signal: events.signal });
  root.addEventListener("focusout", activity, { signal: events.signal });
  root.addEventListener(
    "pointerleave",
    () => {
      pointerOverStage = false;
      activity();
    },
    { signal: events.signal },
  );
  iframe?.addEventListener("load", activity, { signal: events.signal });
  tocButton?.addEventListener("click", () => toggleToc(), { signal: events.signal });
  root
    .querySelector("[data-hono-decks-toc-close]")
    ?.addEventListener("click", () => toggleToc(false), { signal: events.signal });
  root
    .querySelector("[data-hono-decks-help-close]")
    ?.addEventListener("click", () => help?.close(), { signal: events.signal });
  help?.addEventListener(
    "close",
    () => {
      helpRestoreFocus?.focus();
      activity();
    },
    { signal: events.signal },
  );

  root.querySelectorAll("[data-action='previous']").forEach((control) => {
    control.addEventListener("click", () => sendCommand("previous"), { signal: events.signal });
  });
  root.querySelectorAll("[data-hono-decks-mobile-action='previous']").forEach((control) => {
    control.addEventListener("click", () => sendCommand("previous"), { signal: events.signal });
  });
  root.querySelectorAll("[data-action='next']").forEach((control) => {
    control.addEventListener("click", () => sendCommand("next"), { signal: events.signal });
  });
  root.querySelectorAll("[data-hono-decks-mobile-action='next']").forEach((control) => {
    control.addEventListener("click", () => sendCommand("next"), { signal: events.signal });
  });
  root.querySelectorAll("[data-action='fullscreen']").forEach((control) => {
    control.addEventListener(
      "click",
      () => {
        void toggleViewerFullscreen();
      },
      { signal: events.signal },
    );
  });
  root.querySelectorAll("[data-action='goTo']").forEach((control) => {
    control.addEventListener(
      "click",
      () => {
        const index = Number(control.getAttribute("data-slide-index"));
        if (Number.isFinite(index)) sendCommand("goTo", index);
        if (panel?.contains(control) && window.matchMedia("(max-width: 700px)").matches) toggleToc(false);
      },
      { signal: events.signal },
    );
  });
  window.addEventListener("message", handleMessage);
  controllers.set(root, {
    handleKeydown,
    unlockViewerOrientation,
    dispose() {
      state.dispose();
      events.abort();
      clearTimeout(hideTimer);
      window.removeEventListener("message", handleMessage);
      controllers.delete(root);
      root.removeAttribute("data-hono-decks-initialized");
    },
  });
  activity();
}

if (!runtime.globalInitialized) {
  runtime.globalInitialized = true;
  if (typeof MutationObserver !== "undefined")
    new MutationObserver(() => {
      for (const [root, controller] of controllers) if (!root.isConnected) controller.dispose();
    }).observe(document, { childList: true, subtree: true });
  document.addEventListener("fullscreenchange", () => {
    if (document.fullscreenElement) return;
    controllers.forEach((controller) => controller.unlockViewerOrientation());
  });

  document.addEventListener("keydown", (event) => {
    const activeRoot = document.activeElement?.closest?.("[data-hono-decks-viewer]");
    const onlyRoot = controllers.size === 1 ? controllers.keys().next().value : null;
    const target = activeRoot || onlyRoot;
    if (target) controllers.get(target)?.handleKeydown(event);
  });
}
