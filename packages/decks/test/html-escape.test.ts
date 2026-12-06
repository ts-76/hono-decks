import { Hono } from "hono";
import { describe, expect, it } from "vite-plus/test";
import { decksRouter } from "../src/server/router";
import { decodeHtmlEntities, escapeHtml } from "../src/shared/html";
import { manifestDeckSource } from "../src/source/manifest-source";
import { deck } from "./support/router-fixtures";
import { checkSourceFiles, isSyntaxNode, sourceNodes, type SyntaxNode } from "./support/source-check";

const canonical = "shared/html.ts";
const decodedEntities = new Map([
  ["&quot;", '"'],
  ["&#39;", "'"],
  ["&lt;", "<"],
  ["&gt;", ">"],
]);

function stringLiteral(node: unknown): string | undefined {
  if (isSyntaxNode(node) && node.type === "StringLiteral" && typeof node.value === "string") return node.value;
}

function replaceAllCall(node: SyntaxNode) {
  if (node.type !== "CallExpression" || !isSyntaxNode(node.callee) || node.callee.type !== "MemberExpression") return;
  const { object, property, computed } = node.callee;
  if (!isSyntaxNode(object) || !isSyntaxNode(property) || !Array.isArray(node.arguments)) return;
  const method = computed ? stringLiteral(property) : property.type === "Identifier" && property.name;
  if (method !== "replaceAll") return;
  const [from, to] = node.arguments;
  return { receiver: object, from: stringLiteral(from), to: stringLiteral(to) };
}

function decodesAmpBefore(node: SyntaxNode): boolean {
  // Walk only calls on this receiver. Other expressions and functions have their own chains.
  for (let call = replaceAllCall(node); call; call = replaceAllCall(call.receiver)) {
    if (call.from === "&amp;" && call.to === "&") return true;
  }
  return false;
}

function htmlEscapeViolations(source: string, file: string): string[] {
  let handRolled = false;
  let ampDecodedEarly = false;
  const isCanonical = file.replaceAll("\\", "/") === canonical;
  for (const node of sourceNodes(source, file)) {
    if (!isCanonical && node.type === "FunctionDeclaration" && isSyntaxNode(node.id) && node.id.name === "escapeHtml") {
      handRolled = true;
    }
    const call = replaceAllCall(node);
    if (!call) continue;
    if ((call.from === "&" && call.to === "&amp;") || (call.from === "<" && call.to === "&lt;")) {
      handRolled = true;
    }
    if (call.from !== undefined && call.to !== undefined && decodedEntities.get(call.from) === call.to) {
      ampDecodedEarly ||= decodesAmpBefore(call.receiver);
    }
  }

  const violations: string[] = [];
  if (handRolled) {
    violations.push(
      `${file}: use escapeHtml from shared/html.ts. Copied encoders drifted, and some omitted apostrophes.`,
    );
  }
  if (ampDecodedEarly) {
    violations.push(
      `${file}: decode &amp; last, as decodeHtmlEntities does in shared/html.ts. Decoding it first can decode a nested entity.`,
    );
  }
  return violations;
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
  });

  it("rejects the apostrophe-free encoder copied in viewer.ts", () => {
    const copy = `function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}`;
    expect(htmlEscapeViolations(copy, "server/viewer.ts").join("\n")).toContain("shared/html.ts");
  });

  it("rejects a hand-rolled encoder with single-quoted values, regardless of function name", () => {
    const encoder = "const encode = (value: string) => value.replaceAll( '&', '&amp;' );";
    expect(htmlEscapeViolations(encoder, "server/viewer.ts")).toEqual([
      "server/viewer.ts: use escapeHtml from shared/html.ts. Copied encoders drifted, and some omitted apostrophes.",
    ]);
  });

  it("allows independent replacements, even in the same function", () => {
    const independent = `function decode(first: string, second: string) {
  return [first.replaceAll("&amp;", "&"), second.replaceAll("&quot;", '"')];
}
function decodeAmp(value: string) { return value.replaceAll("&amp;", "&"); }
function decodeQuote(value: string) { return value.replaceAll("&quot;", '"'); }`;
    expect(htmlEscapeViolations(independent, "node/ogp.ts")).toEqual([]);
  });

  it("allows the correct replacement order and ignores an example in a comment", () => {
    const source = `// value.replaceAll("&amp;", "&").replaceAll("&quot;", '"');
const decode = (value: string) => value.replaceAll("&quot;", '"').replaceAll("&amp;", "&");`;
    expect(htmlEscapeViolations(source, "node/ogp.ts")).toEqual([]);
  });

  it("rejects decoding ampersands before a different entity on the same chain", () => {
    const source = "const decode = (value: string) => value['replaceAll']('&amp;', '&').replaceAll('&lt;', '<');";
    expect(htmlEscapeViolations(source, "node/ogp.ts").join("\n")).toContain("decode &amp; last");
  });

  it("keeps HTML escaping defined once", async () => {
    expect(await checkSourceFiles(htmlEscapeViolations)).toEqual([]);
  });
});
