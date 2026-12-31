import { describe, expect, it } from "vite-plus/test";
import { readFrontmatter, splitSlideSources } from "../src/deck/frontmatter";

const read = (...lines: string[]) => readFrontmatter(["---", ...lines, "---", "", "# Slide"].join("\n"));

describe("multi-line frontmatter values", () => {
  it("keeps blank lines between paragraphs", () => {
    const { attrs, body } = read("notes: |", "  First paragraph.", "", "  Second: not a key.", "layout: center");
    expect(attrs).toEqual({ notes: "First paragraph.\n\nSecond: not a key.", layout: "center" });
    expect(body).toBe("# Slide");
  });

  it("removes only the shared indentation", () => {
    expect(read("notes: |", "    - Parent", "      - Child", "", "    - Next").attrs.notes).toBe(
      "- Parent\n  - Child\n\n- Next",
    );
  });

  it("drops surrounding blank lines and accepts chomping indicators", () => {
    expect(read("notes: |-", "", "  Text", "", "layout: center").attrs).toEqual({ notes: "Text", layout: "center" });
    expect(read("notes: |+", "  Text", "").attrs).toEqual({ notes: "Text" });
    expect(read("notes: |", "layout: center").attrs).toEqual({ notes: "", layout: "center" });
  });

  it("keeps blank lines inside nested values", () => {
    expect(read("timer:", "  pace: false", "", "  remaining: true", "tags:", "  - a", "", "  - b").attrs).toEqual({
      timer: { pace: false, remaining: true },
      tags: ["a", "b"],
    });
  });

  it("still rejects an unindented line that is not a key", () => {
    expect(() => read("notes: |", "  Text", "", "stray text")).toThrow('Invalid frontmatter line 4: "stray text"');
  });

  it("keeps a slide whose notes contain blank lines in one piece", () => {
    const slides = splitSlideSources("# One\n\n---\nnotes: |\n  First.\n\n  Second.\n---\n\n# Two");
    expect(slides).toHaveLength(2);
    expect(readFrontmatter(slides[1]!).attrs.notes).toBe("First.\n\nSecond.");
  });
});
