import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vite-plus/test";
import { renderPresenterPageAsync } from "../src/renderer/presentation-page";
import { deck } from "./support/router-fixtures";

/** Runs the emitted presenter script and records the commands sent to the current slide frame. */
async function presenter() {
  const threeSlides = { ...deck, slides: [0, 1, 2].map((index) => ({ ...deck.slides[0]!, index })) };
  const html = await renderPresenterPageAsync({ deck: threeSlides, mountPath: "/slides" });
  const scriptTag = html.lastIndexOf("<script");
  const script = html.slice(html.indexOf(">", scriptTag) + 1, html.lastIndexOf("</script>"));
  const commands: unknown[][] = [];
  class Element {
    isContentEditable = false;
    constructor(private readonly tag = "main") {}
    closest(selector: string) {
      const [name, attribute] = this.tag.split(":");
      return selector.split(",").some((part) => {
        if (part === "input:not([type=checkbox])") return name === "input" && attribute !== "checkbox";
        return part.split("[")[0] === name;
      })
        ? this
        : null;
    }
    getAttribute() {
      return null;
    }
  }
  const frame = {
    contentWindow: {
      postMessage: ({ action, index }: { action: string; index?: number }) =>
        commands.push(index === undefined ? [action] : [action, index]),
    },
  };
  const listeners: ((event: object) => void)[] = [];
  const location = { href: "https://slides.example/slides/deck1/presenter", origin: "https://slides.example" };
  runInNewContext(script, {
    window: { location, history: { replaceState() {} }, addEventListener() {} },
    document: {
      hidden: true,
      querySelector: (selector: string) => (selector.endsWith("iframe") ? frame : null),
      querySelectorAll: () => [],
      addEventListener: (type: string, listener: (event: object) => void) => {
        if (type === "keydown") listeners.push(listener);
      },
      dispatchEvent() {},
    },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    CustomEvent: class {},
    HTMLElement: Element,
    URL,
    clearInterval,
    setInterval,
  });
  return {
    commands,
    key: (key: string, { on, ...overrides }: { on?: string; [name: string]: unknown } = {}) => {
      const preventDefault = vi.fn();
      for (const listener of listeners) listener({ key, target: new Element(on), preventDefault, ...overrides });
      return preventDefault;
    },
  };
}

describe("presenter keyboard navigation", () => {
  it("navigates without focusing the slide frame first", async () => {
    const { key, commands } = await presenter();
    for (const name of ["ArrowRight", "PageDown", " ", "ArrowLeft", "PageUp"]) {
      expect(key(name)).toHaveBeenCalledOnce();
    }
    key(" ", { shiftKey: true });
    key("Home");
    key("End");
    expect(commands).toEqual([
      ["next"],
      ["next"],
      ["next"],
      ["previous"],
      ["previous"],
      ["previous"],
      ["goTo", 0],
      ["goTo", 2],
    ]);
  });

  it("keeps clicker keys working after a control was clicked, but not while editing", async () => {
    const { key, commands } = await presenter();
    key("PageDown", { on: "button" });
    key("PageDown", { on: "input:checkbox" });
    expect(commands).toHaveLength(2);
    key(" ", { on: "button" });
    key(" ", { on: "input:checkbox" });
    key("PageDown", { on: "input:number" });
    for (const flag of ["ctrlKey", "metaKey", "altKey", "defaultPrevented"]) key("PageDown", { [flag]: true });
    expect(commands).toHaveLength(2);
  });
});
