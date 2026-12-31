import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vite-plus/test";
import { renderPresentationScript } from "../src/renderer/presentation-script";

class Node {
  attributes = new Map<string, string>();
  children: Node[] = [];
  parent: Node | null = null;
  hidden = false;
  style = { setProperty() {}, removeProperty() {} };
  constructor(attributes: Record<string, string> = {}, children: Node[] = []) {
    for (const [name, value] of Object.entries(attributes)) this.attributes.set(name, value);
    for (const child of children) {
      child.parent = this;
      this.children.push(child);
    }
  }
  getAttribute = (name: string) => this.attributes.get(name) ?? null;
  hasAttribute = (name: string) => this.attributes.has(name);
  setAttribute = (name: string, value: string) => void this.attributes.set(name, value);
  removeAttribute = (name: string) => void this.attributes.delete(name);
  toggleAttribute(name: string, force: boolean) {
    if (force) this.attributes.set(name, "");
    else this.attributes.delete(name);
  }
  matches(selector: string): boolean {
    return selector.split(",").some((part) => {
      const name = /^\[([\w-]+)\]$/.exec(part.trim())?.[1];
      return name ? this.hasAttribute(name) : part === ".line" && this.hasAttribute("line");
    });
  }
  closest(selector: string): Node | null {
    return this.matches(selector) ? this : (this.parent?.closest(selector) ?? null);
  }
  querySelectorAll(selector: string): Node[] {
    return this.children.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  addEventListener() {}
}

const fire = (attributes: Record<string, string> = {}, children: Node[] = []) =>
  new Node({ "data-hono-decks-fire": "", ...attributes }, children);
const code = (steps: unknown, lines = 3) =>
  new Node(
    { "data-hono-decks-code-steps": typeof steps === "string" ? steps : JSON.stringify(steps) },
    Array.from({ length: lines }, () => new Node({ line: "" })),
  );
const lit = (block: Node) =>
  block.children.flatMap((line, i) => (line.hasAttribute("data-code-dimmed") ? [] : [i + 1]));

function present(children: Node[]) {
  const slides = [new Node({ "data-transition": "none" }, children), new Node({ "data-transition": "none" })];
  const listeners = new Map<string, (event: object) => void>();
  const location = { href: "https://slides.example/render", search: "", origin: "https://slides.example" };
  const window = {
    location,
    parent: null as unknown,
    history: { replaceState: (_: unknown, __: string, url: URL) => void (location.href = url.href) },
    addEventListener() {},
  };
  window.parent = window;
  const body = new Node();
  runInNewContext(renderPresentationScript().replace(/^<script>\s*|\s*<\/script>$/gi, ""), {
    window,
    URL,
    URLSearchParams,
    HTMLElement: Node,
    document: {
      body,
      querySelector: () => null,
      querySelectorAll: (selector: string) => (selector === ".slide" ? slides : []),
      addEventListener: (type: string, listener: (event: object) => void) => listeners.set(type, listener),
    },
    getComputedStyle: () => ({ getPropertyValue: () => "", backgroundImage: "none" }),
    navigator: {},
    setTimeout: () => 0,
  });
  const press = (key: string) => listeners.get("keydown")!({ key, target: body, preventDefault() {} });
  const position = () => {
    const { searchParams } = new URL(location.href);
    return `${searchParams.get("slide")}.${searchParams.get("step")}`;
  };
  return { next: () => press("ArrowRight"), previous: () => press("ArrowLeft"), position };
}

describe("stepped code blocks", () => {
  it("moves through the steps before leaving the slide, and back", () => {
    const block = code([[1, 2], [3], "all"]);
    const deck = present([block]);
    expect(lit(block)).toEqual([1, 2]);
    deck.next();
    expect(lit(block)).toEqual([3]);
    deck.next();
    expect(lit(block)).toEqual([1, 2, 3]);
    deck.next();
    expect(deck.position()).toBe("2.0");
    deck.previous();
    expect(deck.position()).toBe("1.2");
    deck.previous();
    expect(lit(block)).toEqual([3]);
  });

  it("shares one sequence with fires in source order", () => {
    const before = fire();
    const block = code([[1], [2]]);
    const after = fire();
    const deck = present([before, block, after]);
    const state = () => [
      !before.hasAttribute("data-fire-hidden"),
      lit(block)[0],
      !after.hasAttribute("data-fire-hidden"),
    ];
    expect(state()).toEqual([false, 1, false]);
    deck.next();
    expect(state()).toEqual([true, 1, false]);
    deck.next();
    expect(state()).toEqual([true, 2, false]);
    deck.next();
    expect(state()).toEqual([true, 2, true]);
    deck.next();
    expect(deck.position()).toBe("2.0");
  });

  it.each<Record<string, string>>([{}, { "data-fire-at": "2" }])(
    "starts after the fire around it has revealed it (%o)",
    (attributes) => {
      const block = code([[1], [2]]);
      const wrapper = fire(attributes, [block]);
      const deck = present([wrapper]);
      while (wrapper.hasAttribute("data-fire-hidden")) {
        expect(lit(block)).toEqual([1]);
        deck.next();
      }
      expect(lit(block)).toEqual([1]);
      deck.next();
      expect(lit(block)).toEqual([2]);
      deck.next();
      expect(deck.position()).toBe("2.0");
    },
  );

  it("ignores a malformed step list", () => {
    const deck = present([code("not json")]);
    deck.next();
    expect(deck.position()).toBe("2.0");
  });
});
