import type { ShikiTransformer } from "shiki";
import { closestName } from "../../shared/suggest";

/** Lines to emphasize at one step; `all` keeps the whole block at full strength. */
export type CodeStep = number[] | "all";

export interface CodeOptions {
  title?: string;
  /** Existing file to show instead of the block's own text. */
  file?: string;
  steps?: CodeStep[];
  /** Fence options that have no effect, for author warnings. */
  unsupported: string[];
}

const OPTION = /\{([^}]*)\}|([A-Za-z][\w-]*)=(?:"([^"]*)"|'([^']*)'|([^\s{}]+))|[^\s{}]+/g;

/** Splits a fence's info string. The language may be left out: ` ```title="notes" `. */
export function splitCodeInfo(
  lang: string | null | undefined,
  meta: string | null | undefined,
): { lang?: string; meta: string } {
  if (lang && /^(?:\{|[A-Za-z][\w-]*=)/.test(lang)) return { meta: [lang, meta].filter(Boolean).join(" ") };
  return { ...(lang ? { lang } : {}), meta: meta ?? "" };
}

/** Reads the text after a fence language: `{2-3|5|all} title="server.ts"`. */
export function parseCodeOptions(meta: string | null | undefined): CodeOptions {
  const options: CodeOptions = { unsupported: [] };
  for (const match of (meta ?? "").matchAll(OPTION)) {
    const [text, lines, name] = match;
    const value = match[3] ?? match[4] ?? match[5];
    if (lines !== undefined) {
      const steps = parseCodeSteps(lines);
      if (steps && !options.steps) options.steps = steps;
      else options.unsupported.push(text);
    } else if ((name === "title" || name === "filename") && value) {
      options.title = value;
    } else if (name === "file" && value) {
      options.file = value;
    } else {
      options.unsupported.push(text);
    }
  }
  return options;
}

/** Parses `2`, `2-3,7`, and stepped values such as `2-3|5|all`. Returns undefined when invalid. */
export function parseCodeSteps(value: string): CodeStep[] | undefined {
  const steps: CodeStep[] = [];
  for (const part of value.split("|")) {
    const text = part.trim();
    if (text === "all" || text === "*") {
      steps.push("all");
      continue;
    }
    const lines = new Set<number>();
    for (const item of text.split(",")) {
      const range = /^\s*(\d{1,5})(?:\s*-\s*(\d{1,5}))?\s*$/.exec(item);
      if (!range) return undefined;
      const start = Number(range[1]);
      const end = Number(range[2] ?? range[1]);
      if (start < 1 || end < start) return undefined;
      for (let line = start; line <= end; line += 1) lines.add(line);
    }
    steps.push([...lines].sort((a, b) => a - b));
  }
  return steps;
}

export function codeOptionHint(option: string): string {
  if (option.startsWith("{")) return "Use line numbers such as {2}, {2-3,7}, or steps such as {2-3|5|all}.";
  const near = closestName(option.replace(/=.*$/, ""), ["title", "filename", "file"]);
  return near ? `Did you mean ${near}="…"?` : 'Supported options are line numbers in braces, title="…", and file="…".';
}

/** The largest line used by `steps` that the code does not have. */
export function lineBeyondCode(steps: CodeStep[], code: string): number | undefined {
  const count = code.split("\n").length;
  const largest = Math.max(0, ...steps.flatMap((step) => (step === "all" ? [] : step)));
  return largest > count ? largest : undefined;
}

/**
 * Marks the lines that step aside for the first step. With several steps, the
 * presentation script moves the marks using the list stored on `<pre>`.
 */
export function codeStepsTransformer(steps: CodeStep[]): ShikiTransformer {
  const [first] = steps;
  return {
    name: "hono-decks:code-steps",
    pre(node) {
      if (steps.length > 1) node.properties["data-hono-decks-code-steps"] = JSON.stringify(steps);
    },
    line(node, line) {
      if (first !== undefined && first !== "all" && !first.includes(line)) node.properties["data-code-dimmed"] = "";
    },
  };
}
