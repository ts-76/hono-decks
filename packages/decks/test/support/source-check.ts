import { parse } from "@babel/parser";
import { glob, readFile } from "node:fs/promises";
import { join } from "node:path";

const srcRoot = join(import.meta.dirname, "..", "..", "src");

export type SyntaxNode = { type: string; [key: string]: unknown };

export function isSyntaxNode(value: unknown): value is SyntaxNode {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
}

function* walk(value: unknown): Generator<SyntaxNode> {
  if (Array.isArray(value)) {
    for (const child of value) yield* walk(child);
  } else if (isSyntaxNode(value)) {
    yield value;
    for (const child of Object.values(value)) yield* walk(child);
  }
}

export function sourceNodes(source: string, file: string): Generator<SyntaxNode> {
  const { program } = parse(source, {
    sourceType: "module",
    sourceFilename: file,
    plugins: ["typescript"],
    attachComment: false,
  });
  return walk(program);
}

export async function checkSourceFiles(check: (source: string, file: string) => string[]): Promise<string[]> {
  const violations: string[] = [];
  for await (const file of glob("**/*.ts", { cwd: srcRoot, exclude: ["**/*.d.ts"] })) {
    violations.push(...check(await readFile(join(srcRoot, file), "utf8"), file));
  }
  return violations;
}
