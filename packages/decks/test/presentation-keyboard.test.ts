import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vite-plus/test";
import { renderPresentationScript } from "../src/renderer/presentation-script";

// Run the emitted runtime with a minimal DOM boundary, so the tests exercise
// the registered listener and navigation state rather than matching source text.
function presentation({ prefetch = false, saveData = false } = {}) {
  class TestImage {
    src = "https://slides.example/image.png";
    srcset = "";
    sizes = "";
    loading = "lazy";
    decode = vi.fn(() => Promise.resolve());
  }
  const idle: Array<() => void> = [];
  class Element {
    hidden = false;
    isContentEditable = false;
    interactive = false;
    attributes = new Map<string, string>();
    style = { setProperty() {}, removeProperty() {} };
    getAttribute(name: string) {
      return this.attributes.get(name) ?? null;
    }
    setAttribute(name: string, value: string) {
      this.attributes.set(name, value);
    }
    removeAttribute(name: string) {
      this.attributes.delete(name);
    }
    hasAttribute(name: string) {
      return this.attributes.has(name);
    }
    closest() {
      return this.interactive ? this : null;
    }
    images: TestImage[] = [];
    querySelectorAll(selector?: string) {
      return selector === "img" ? this.images : [];
    }
    addEventListener() {}
  }
  const slides = [new Element(), new Element(), new Element()];
  // Exercise synchronous keyboard and prefetch behavior. The browser suite
  // covers the default animated transition with a real compositor.
  for (const slide of slides) slide.setAttribute("data-transition", "none");
  const images = [new TestImage(), new TestImage()];
  if (prefetch) {
    slides[1]!.images.push(images[0]!);
    slides[2]!.images.push(images[1]!);
  }
  slides[0]!.setAttribute("aria-label", "Opening");
  const timers = new Map<number, () => void>();
  let timerId = 0;
  let hidden = false;
  const listeners = new Map<string, (event: object) => void>();
  const body = new Element();
  const location = { href: "https://slides.example/render", search: "", origin: "https://slides.example" };
  const window = {
    location,
    parent: null as unknown,
    history: {
      replaceState(_state: unknown, _title: string, url: URL) {
        location.href = url.href;
      },
    },
    setInterval(callback: () => void, delay: number) {
      expect(delay).toBeGreaterThanOrEqual(1000);
      timers.set(++timerId, callback);
      return timerId;
    },
    clearInterval(id: number) {
      timers.delete(id);
    },
    addEventListener() {},
  };
  const postMessage = vi.fn();
  window.parent = { postMessage };
  runInNewContext(renderPresentationScript().replace(/^<script>\s*|\s*<\/script>$/gi, ""), {
    window,
    URL,
    URLSearchParams,
    HTMLElement: Element,
    document: {
      get hidden() {
        return hidden;
      },
      body,
      querySelector: () => null,
      querySelectorAll: (selector: string) => (selector === ".slide" ? slides : []),
      addEventListener: (type: string, listener: (event: object) => void) => listeners.set(type, listener),
    },
    getComputedStyle: () => ({ getPropertyValue: () => "", backgroundImage: "none" }),
    navigator: { connection: { saveData } },
    setTimeout: (callback: () => void) => {
      idle.push(callback);
      return idle.length;
    },
  });
  const runtime = (
    window as typeof window & {
      __honoDecksPresentationRuntime: {
        play(intervalMs?: number): void;
        pause(): void;
        getSnapshot(): { title: string; isPlaying: boolean };
        subscribe(fn: () => void): () => void;
      };
    }
  ).__honoDecksPresentationRuntime;
  return {
    runtime,
    postMessage,
    timers,
    tick: () => {
      for (const callback of timers.values()) callback();
    },
    hide: () => {
      hidden = true;
      listeners.get("visibilitychange")!({});
    },
    key: (key: string, overrides: object = {}) => {
      const preventDefault = vi.fn();
      listeners.get("keydown")!({ key, target: body, preventDefault, ...overrides });
      return preventDefault;
    },
    images,
    flushPreloads: () => idle.splice(0).forEach((callback) => callback()),
    body,
    element: () => new Element(),
    slide: () => new URL(location.href).searchParams.get("slide"),
  };
}

describe("presentation playback", () => {
  it("shares one timer per deck, stops at the end and keeps slide titles out of frame messages", () => {
    const { runtime, timers, tick, postMessage } = presentation();
    const other = presentation();
    const changed = vi.fn();
    const unsubscribe = runtime.subscribe(changed);
    expect(runtime.getSnapshot()).toMatchObject({ title: "Opening", isPlaying: false });
    expect(postMessage.mock.calls[0]![0]).toEqual({
      type: "hono-decks:state",
      index: 0,
      slideCount: 3,
      stepIndex: 0,
      stepCount: 0,
    });
    for (const delay of [NaN, 0, 999, 1000.5, 2 ** 31]) runtime.play(delay);
    expect(timers.size).toBe(0);
    runtime.play();
    expect(changed).toHaveBeenCalledOnce();
    runtime.play(2000);
    expect(timers.size).toBe(1);
    tick();
    expect(runtime.getSnapshot()).toMatchObject({ index: 1, title: "", isPlaying: true });
    expect(other.runtime.getSnapshot()).toMatchObject({ index: 0, isPlaying: false });
    unsubscribe();
    changed.mockClear();
    tick();
    expect(runtime.getSnapshot()).toMatchObject({ index: 2, isPlaying: false });
    runtime.play();
    expect(timers.size).toBe(0);
    expect(changed).not.toHaveBeenCalled();
  });

  it("stops on pause, manual navigation and backgrounding", () => {
    const { runtime, key, hide, timers, tick, slide } = presentation();
    runtime.play();
    runtime.pause();
    tick();
    expect(slide()).toBe("1");
    runtime.play();
    key("ArrowRight");
    expect(runtime.getSnapshot().isPlaying).toBe(false);
    runtime.play();
    hide();
    runtime.play();
    expect(timers.size).toBe(0);
    tick();
    expect(slide()).toBe("2");
  });
});

describe("presentation keyboard navigation", () => {
  it("advances with arrow and space keys and prevents native scrolling", () => {
    const runtime = presentation();
    expect(runtime.key("ArrowRight")).toHaveBeenCalledOnce();
    expect(runtime.slide()).toBe("2");
    runtime.key("ArrowLeft");
    expect(runtime.slide()).toBe("1");
    expect(runtime.key(" ")).toHaveBeenCalledOnce();
    expect(runtime.slide()).toBe("2");
  });

  it("accepts clicker, boundary, and reverse space keys", () => {
    const runtime = presentation();
    expect(runtime.key("PageDown")).toHaveBeenCalledOnce();
    expect(runtime.slide()).toBe("2");
    runtime.key("PageUp");
    expect(runtime.slide()).toBe("1");
    runtime.key("End");
    expect(runtime.slide()).toBe("3");
    runtime.key(" ", { shiftKey: true });
    expect(runtime.slide()).toBe("2");
    runtime.key("Home");
    expect(runtime.slide()).toBe("1");
  });

  it("leaves page scrolling keys to the browser in the overview", () => {
    const runtime = presentation();
    runtime.body.setAttribute("data-overview-mode", "");
    for (const key of ["PageDown", "PageUp", "Home", "End"]) expect(runtime.key(key)).not.toHaveBeenCalled();
    expect(runtime.slide()).toBe("1");
  });

  it.each(["ArrowRight", "PageDown", " ", "f", "p", "o"])(
    "leaves %s to interactive controls and editable content",
    (key) => {
      const runtime = presentation();
      const control = runtime.element();
      control.interactive = true;
      expect(runtime.key(key, { target: control })).not.toHaveBeenCalled();
      control.interactive = false;
      control.isContentEditable = true;
      expect(runtime.key(key, { target: control })).not.toHaveBeenCalled();
      expect(runtime.slide()).toBe("1");
    },
  );

  it.each(["metaKey", "ctrlKey", "altKey", "defaultPrevented"])("respects %s", (flag) => {
    const runtime = presentation();
    expect(runtime.key("ArrowRight", { [flag]: true })).not.toHaveBeenCalled();
    expect(runtime.slide()).toBe("1");
  });
});

describe("next slide image preparation", () => {
  it("decodes only the next slide and reuses prepared images on return navigation", () => {
    const runtime = presentation({ prefetch: true });
    runtime.flushPreloads();
    expect(runtime.images[0]!.loading).toBe("eager");
    expect(runtime.images[0]!.decode).toHaveBeenCalledOnce();
    expect(runtime.images[1]!.decode).not.toHaveBeenCalled();
    runtime.key("ArrowRight");
    runtime.flushPreloads();
    expect(runtime.images[0]!.decode).toHaveBeenCalledOnce();
    expect(runtime.images[1]!.decode).toHaveBeenCalledOnce();
    runtime.key("ArrowLeft");
    runtime.flushPreloads();
    expect(runtime.images[0]!.decode).toHaveBeenCalledOnce();
  });

  it("honors data saver for speculative loads while still preparing requested slides", () => {
    const runtime = presentation({ prefetch: true, saveData: true });
    runtime.flushPreloads();
    expect(runtime.images[0]!.decode).not.toHaveBeenCalled();
    runtime.key("ArrowRight");
    expect(runtime.images[0]!.decode).toHaveBeenCalledOnce();
  });
});
