import { describe, expect, it } from "vite-plus/test";
import { safeFilename, stripEdges } from "../src/shared/edge";
import { checkSourceFiles, sourceNodes } from "./support/source-check";

// 2bbf1eb removed this alternation from export filenames.
const dashTrimPatterns = new Set(["^-+|-+$", "-+$|^-+"]);

function dashTrimViolations(source: string, file: string): string[] {
  for (const node of sourceNodes(source, file)) {
    if (node.type === "RegExpLiteral" && typeof node.pattern === "string" && dashTrimPatterns.has(node.pattern)) {
      return [
        `${file}: use stripEdges from shared/edge.ts (or safeFilename for download names). An alternation that trims dashes from both ends is polynomial on a long run of dashes.`,
      ];
    }
  }
  return [];
}

describe("token edges", () => {
  it("trims dash runs in linear time and keeps the export filename shape", () => {
    expect(safeFilename("-".repeat(20_000))).toBe("deck");
    expect(safeFilename("---Deck One---")).toBe("Deck-One");
    expect(safeFilename("Deck One")).toBe("Deck-One");
    expect(stripEdges("---fade---", "-")).toBe("fade");
  });

  it("rejects the dash-trim regex removed from browser-export.ts in 2bbf1eb", () => {
    const removed = 'const filename = value.replaceAll(/^-+|-+$/g, "");';
    expect(dashTrimViolations(removed, "server/browser-export.ts").join("\n")).toContain("stripEdges");
  });

  it("rejects the same dash-trim regex with the alternatives reversed", () => {
    const reversed = 'const filename = value.replaceAll(/-+$|^-+/g, "");';
    expect(dashTrimViolations(reversed, "server/browser-export.ts").join("\n")).toContain("stripEdges");
  });

  it("allows comments and strings describing the removed regex", () => {
    const example = `// The old file used /^-+|-+$/g.
const previousPattern = "/^-+|-+$/g";`;
    expect(dashTrimViolations(example, "server/browser-export.ts")).toEqual([]);
  });

  it("keeps dash-edge trimming out of regular expressions", async () => {
    expect(await checkSourceFiles(dashTrimViolations)).toEqual([]);
  });
});
