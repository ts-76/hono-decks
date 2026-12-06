import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { buildAssetRefs } from "../src/generator/assets";
import { normalizeMountPath, normalizePath } from "../src/shared/path-text";
import { createDeckPaths } from "../src/server/paths";

const srcRoot = join(import.meta.dirname, "..", "src");
const canonical = "shared/path-text.ts";

/** `^\/+|\/+$` — polynomial on a long slash run. 2bbf1eb removed it from the route map. */
const polynomialSlashTrim = /\^\\\/\+\|\\\/\+\$/;

export function pathNormalizationViolations(source: string, file: string): string[] {
  const violations: string[] = [];
  if (polynomialSlashTrim.test(source)) {
    violations.push(
      `${file}: use normalizeMountPath from shared/path-text.ts. An alternation that trims slashes from both ends is polynomial on a long run of slashes.`,
    );
  }
  if (file !== canonical && /function normalize(?:Path|MountPath)\b/.test(source)) {
    violations.push(
      `${file}: import normalizePath and normalizeMountPath from shared/path-text.ts instead of copying them.`,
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
    const removed = 'return `/${trimmed.replace(/^\\/+|\\/+$/g, "")}`;';
    expect(pathNormalizationViolations(removed, "server/paths.ts").join("\n")).toContain("normalizeMountPath");
  });

  it("rejects a second copy of the mount normalizer", () => {
    const copy = `function normalizeMountPath(value: string): string {
  const withLeadingSlash = value.startsWith("/") ? value : \`/\${value}\`;
  return withLeadingSlash.replace(/\\/$/, "");
}`;
    expect(pathNormalizationViolations(copy, "generator/assets.ts").join("\n")).toContain("shared/path-text.ts");
  });

  it("keeps path normalization defined once", async () => {
    const violations: string[] = [];
    for (const file of await sourceFiles(srcRoot)) {
      const source = await readFile(file, "utf8");
      violations.push(...pathNormalizationViolations(source, relative(srcRoot, file)));
    }
    expect(violations).toEqual([]);
  });
});
