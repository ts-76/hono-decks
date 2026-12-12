const GROUPING_AT_RULES = new Set(["media", "supports", "container", "layer", "scope", "document", "starting-style"]);

/**
 * Rewrites each base and component selector to `:where(selector)`, keeping pseudo-elements
 * outside (`:where(.a)::before`). Recurses into nested rules and grouping at-rules. Leaves
 * `@keyframes`, `@font-face`, `@page`, and declarations untouched.
 */
export function compileSelectors(css: string, scope = "", layered = false): string {
  let output = "";
  let index = 0;
  while (index < css.length) {
    const preludeEnd = findPreludeEnd(css, index);
    if (preludeEnd === -1) {
      output += css.slice(index);
      break;
    }
    const prelude = css.slice(index, preludeEnd);
    if (css[preludeEnd] === ";") {
      output += css.slice(index, preludeEnd + 1);
      index = preludeEnd + 1;
      continue;
    }
    const blockEnd = findBlockEnd(css, preludeEnd);
    const block = css.slice(preludeEnd + 1, blockEnd);
    const trimmed = prelude.trim();
    if (trimmed.startsWith("@")) {
      const name = /^@([\w-]+)/.exec(trimmed)?.[1]?.toLowerCase() ?? "";
      const defaults = layered || /^@layer\s+hono-decks\.(base|components)$/.test(trimmed);
      const body = GROUPING_AT_RULES.has(name) ? compileSelectors(block, scope, defaults) : block;
      output += `${prelude}{${body}}`;
    } else if (!layered) {
      output += `${prelude}{${block}}`;
    } else {
      const leading = /^\s*/.exec(prelude)![0];
      const body = block.includes("{") ? compileSelectors(block, "", true) : block;
      output += `${leading}${wrapSelectorList(trimmed, scope)}{${body}}`;
    }
    index = blockEnd + 1;
  }
  return output;
}

function wrapSelectorList(list: string, scope: string): string {
  return splitTopLevel(list, ",")
    .map((selector) => wrapSelector(scope + selector.trim()))
    .join(",");
}

function wrapSelector(selector: string): string {
  // Relative selectors need an explicit nesting anchor inside a functional pseudo-class.
  if (/^[>+~]/.test(selector)) selector = `& ${selector}`;
  const pseudoElement = findPseudoElement(selector);
  const head = pseudoElement === -1 ? selector : selector.slice(0, pseudoElement);
  const tail = pseudoElement === -1 ? "" : selector.slice(pseudoElement);
  return head.trim() ? `:where(${head.trim()})${tail}` : selector;
}

/** Index of the first top-level `::name` or legacy `:before`/`:after`, or -1. */
function findPseudoElement(selector: string): number {
  let depth = 0;
  let quote = "";
  for (let i = 0; i < selector.length; i += 1) {
    const char = selector[i]!;
    if (quote) {
      if (char === "\\") i += 1;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    else if (depth === 0 && char === ":") {
      if (selector[i + 1] === ":") return i;
      if (/^:(?:before|after|first-line|first-letter)\b/i.test(selector.slice(i))) return i;
    }
  }
  return -1;
}

function splitTopLevel(value: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i]!;
    if (quote) {
      if (char === "\\") i += 1;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    else if (depth === 0 && char === separator) {
      parts.push(value.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}

/** Position of the `{` or `;` ending the prelude that starts at `start`, or -1. */
function findPreludeEnd(css: string, start: number): number {
  let depth = 0;
  let quote = "";
  for (let i = start; i < css.length; i += 1) {
    const char = css[i]!;
    if (quote) {
      if (char === "\\") i += 1;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end === -1 ? css.length : end + 1;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    else if (depth === 0 && (char === "{" || char === ";")) return i;
  }
  return -1;
}

/** Position of the `}` matching the `{` at `open`. */
function findBlockEnd(css: string, open: number): number {
  let depth = 0;
  let quote = "";
  for (let i = open; i < css.length; i += 1) {
    const char = css[i]!;
    if (quote) {
      if (char === "\\") i += 1;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end === -1 ? css.length : end + 1;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return css.length - 1;
}
