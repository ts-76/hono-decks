/** Dependency policy of the Void preset, outside the deck compiler. */
export const voidDependencies = [
  ["void", "void@>=1.21.1 <1.22.0"],
  ["vite", "vite@^8.4.2"],
  ["hono", "hono@^4.13.26"],
  ["yaml", "yaml@^2.9.1"],
  ["shiki", "shiki@^4.5.0"],
  ["@shikijs/transformers", "@shikijs/transformers@^4.5.0"],
];

/** Pre-0.9 adapters on existing Void 1.1 hosts still use parser peers. */
export const legacyMarkdownDependencies = [
  ["markdown-exit", "markdown-exit@^1.3.0"],
  ["markdown-it-container", "markdown-it-container@^4.0.0"],
];

export const previousVoidDependencies = [
  ["void", "void@>=1.2.1 <1.3.0"],
  ["vite", "vite@^8.0.16"],
  ["hono", "hono@^4.13.16"],
  ...voidDependencies.slice(3),
];

export function voidCompiler(require: NodeJS.Require) {
  try {
    require.resolve("void-plugin-hono-jsx/markdown/compiler");
    return "void-plugin-hono-jsx/markdown/compiler";
  } catch {
    return "@ts-76/hono-markdown/compiler";
  }
}
