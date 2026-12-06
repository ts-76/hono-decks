import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { Hono } from "hono";
import { describe, expect, it } from "vite-plus/test";
import { decodeHtmlEntities, escapeHtml } from "../src/shared/html";
import { decksRouter } from "../src/server/router";
import { manifestDeckSource } from "../src/source/manifest-source";
import { deck } from "./support/router-fixtures";

const srcRoot = join(import.meta.dirname, "..", "src");
const canonical = "shared/html.ts";

export function htmlEscapeViolations(source: string, file: string): string[] {
  const violations: string[] = [];
  const handRolled =
    source.includes('.replaceAll("&", "&amp;")') ||
    source.includes('.replaceAll("<", "&lt;")') ||
    (file !== canonical && /function escapeHtml\b/.test(source));
  if (handRolled) {
    violations.push(
      `${file}: use escapeHtml from shared/html.ts. Copied encoders drifted, and some omitted apostrophes.`,
    );
  }
  const amp = source.indexOf('.replaceAll("&amp;", "&")');
  const quot = source.indexOf('.replaceAll("&quot;"');
  if (amp !== -1 && quot !== -1 && amp < quot) {
    violations.push(
      `${file}: decode &amp; last, as decodeHtmlEntities does in shared/html.ts. Decoding it first turns &amp;quot; into a quote.`,
    );
  }
  return violations;
}

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return Promise.resolve(path.endsWith(".ts") && !path.endsWith(".d.ts") ? [path] : []);
    }),
  );
  return files.flat();
}

describe("HTML escaping", () => {
  it("escapes the five HTML characters and decodes &amp; last", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
    expect(decodeHtmlEntities("&amp;quot;Nested&amp;quot; &quot;Plain&quot; &amp;")).toBe(
      '&quot;Nested&quot; "Plain" &',
    );
  });

  it("escapes apostrophes in viewer text that the copied encoder left raw", async () => {
    const app = new Hono();
    app.route(
      "/slides",
      decksRouter({
        source: manifestDeckSource({
          decks: [{ ...deck, meta: { ...deck.meta, title: "It's a deck" } }],
        }),
      }),
    );
    const html = await (await app.request("/slides/deck1")).text();
    expect(html).toContain("<title>It&#39;s a deck</title>");
  });

  it("rejects the entity order removed from node/ogp.ts in 2bbf1eb", () => {
    const removed = `function decodeHtmlEntities(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}`;
    expect(htmlEscapeViolations(removed, "node/ogp.ts").join("\n")).toContain("decode &amp; last");
    expect(decodeHtmlEntities("&amp;quot;")).toBe("&quot;");
    expect(
      "&amp;quot;"
        .replaceAll("&amp;", "&")
        .replaceAll("&quot;", '"')
        .replaceAll("&#39;", "'")
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">"),
    ).toBe('"');
  });

  it("rejects the apostrophe-free encoder copied in viewer.ts", () => {
    const copy = `function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}`;
    expect(htmlEscapeViolations(copy, "server/viewer.ts").join("\n")).toContain("shared/html.ts");
  });

  it("keeps HTML escaping defined once", async () => {
    const violations: string[] = [];
    for (const file of await sourceFiles(srcRoot)) {
      violations.push(...htmlEscapeViolations(await readFile(file, "utf8"), relative(srcRoot, file)));
    }
    expect(violations).toEqual([]);
  });
});
