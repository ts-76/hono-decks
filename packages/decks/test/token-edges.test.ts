import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { safeFilename, stripEdges } from "../src/shared/edge";

const srcRoot = join(import.meta.dirname, "..", "src");

/** `^-+|-+$` — the edge trim 2bbf1eb removed from export filenames. */
const polynomialDashTrim = /\^-\+\|-\+\$/;

export function dashTrimViolations(source: string, file: string): string[] {
  if (!polynomialDashTrim.test(source)) return [];
  return [
    `${file}: use stripEdges from shared/edge.ts (or safeFilename for download names). An alternation that trims dashes from both ends is polynomial on a long run of dashes.`,
  ];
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

describe("token edges", () => {
  it("trims dash runs in linear time and keeps the export filename shape", () => {
    expect(safeFilename("-".repeat(20_000))).toBe("deck");
    expect(safeFilename("---Deck One---")).toBe("Deck-One");
    expect(safeFilename("Deck One")).toBe("Deck-One");
    expect(stripEdges("---fade---", "-")).toBe("fade");
  });

  it("rejects the dash-trim regex removed from browser-export.ts in 2bbf1eb", () => {
    const removed = '.replaceAll(/^-+|-+$/g, "");';
    expect(dashTrimViolations(removed, "server/browser-export.ts").join("\n")).toContain("stripEdges");
  });

  it("keeps dash-edge trimming out of regular expressions", async () => {
    const violations: string[] = [];
    for (const file of await sourceFiles(srcRoot)) {
      violations.push(...dashTrimViolations(await readFile(file, "utf8"), relative(srcRoot, file)));
    }
    expect(violations).toEqual([]);
  });
});
