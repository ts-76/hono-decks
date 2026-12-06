import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vite-plus/test";
import { buildAssetRefs } from "../src/generator/assets";
import { createDeckPaths } from "../src/server/paths";
import { normalizeMountPath, normalizePath } from "../src/shared/path-text";
import { checkSourceFiles, isSyntaxNode, sourceNodes } from "./support/source-check";

const canonical = "shared/path-text.ts";

/** `^\/+|\/+$` — polynomial on a long slash run. 2bbf1eb removed it from the route map. */
const slashTrimPatterns = new Set(["^\\/+|\\/+$", "\\/+$|^\\/+"]);

function pathNormalizationViolations(source: string, file: string): string[] {
  const nodes = [...sourceNodes(source, file)];
  const violations: string[] = [];
  if (
    nodes.some(
      (node) =>
        node.type === "RegExpLiteral" && typeof node.pattern === "string" && slashTrimPatterns.has(node.pattern),
    )
  ) {
    violations.push(
      `${file}: use normalizeMountPath from shared/path-text.ts. An alternation that trims slashes from both ends is polynomial on a long run of slashes.`,
    );
  }
  if (
    file.replaceAll("\\", "/") !== canonical &&
    nodes.some(
      (node) =>
        node.type === "FunctionDeclaration" &&
        isSyntaxNode(node.id) &&
        (node.id.name === "normalizePath" || node.id.name === "normalizeMountPath"),
    )
  ) {
    violations.push(
      `${file}: import normalizePath and normalizeMountPath from shared/path-text.ts instead of copying them.`,
    );
  }
  return violations;
}

describe("path normalization", () => {
  it("collapses slash runs in linear time and keeps a root mount", () => {
    expect(normalizeMountPath(`${"/".repeat(20_000)}slides${"/".repeat(20_000)}`)).toBe("/slides");
    expect(normalizeMountPath("/")).toBe("/");
    expect(normalizeMountPath("  decks/  ")).toBe("/decks");
    expect(normalizePath(".\\foo//bar")).toBe("foo/bar");
    expect(createDeckPaths(`${"/".repeat(20_000)}slides${"/".repeat(20_000)}`, "intro").viewer).toBe("/slides/intro");
  });

  it("builds asset URLs with the same mount path as the route map", async () => {
    const [rooted] = await buildAssetRefs("intro", ["decks/intro/assets/hero.png"], {
      root: "decks",
      mountPath: "//slides/",
    });
    const [rootMount] = await buildAssetRefs("intro", ["decks/intro/assets/hero.png"], {
      root: "decks",
      mountPath: "/",
    });
    expect(rooted?.publicPath).toBe("/slides/intro/assets/hero.png");
    expect(rootMount?.publicPath).toBe("/intro/assets/hero.png");
    expect(createDeckPaths("//slides/", "intro").assets).toBe("/slides/intro/assets");
  });

  it("rejects the slash-trim regex removed from server/paths.ts in 2bbf1eb", () => {
    const removed = 'const mount = trimmed.replace(/^\\/+|\\/+$/g, "");';
    expect(pathNormalizationViolations(removed, "server/paths.ts").join("\n")).toContain("alternation");
  });

  it("rejects the slash-trim regex with the alternatives reversed", () => {
    const reversed = 'const mount = trimmed.replace(/\\/+$|^\\/+/g, "");';
    expect(pathNormalizationViolations(reversed, "server/paths.ts").join("\n")).toContain("alternation");
  });

  it("allows comments and strings describing the removed slash-trim regex", () => {
    const regex = "/^\\/+|\\/+$/g";
    const documentation = "/* " + regex + " */\nconst example = " + JSON.stringify(regex) + ";";
    expect(pathNormalizationViolations(documentation, "server/paths.ts")).toEqual([]);
  });

  it("allows the shared definitions with either path separator", async () => {
    const source = await readFile(new URL("../src/shared/path-text.ts", import.meta.url), "utf8");
    expect(pathNormalizationViolations(source, "shared/path-text.ts")).toEqual([]);
    expect(pathNormalizationViolations(source, "shared\\path-text.ts")).toEqual([]);
  });

  it("rejects a second copy of the mount normalizer", () => {
    const copy = `function normalizeMountPath(value: string): string {
  const withLeadingSlash = value.startsWith("/") ? value : \`/\${value}\`;
  return withLeadingSlash.replace(/\\/$/, "");
}`;
    expect(pathNormalizationViolations(copy, "generator/assets.ts").join("\n")).toContain("shared/path-text.ts");
  });

  it("keeps path normalization defined once", async () => {
    expect(await checkSourceFiles(pathNormalizationViolations)).toEqual([]);
  });
});
