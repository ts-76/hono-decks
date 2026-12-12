/**
 * hono-decks splits its CSS by how freely applications may override it:
 *
 * - `@layer hono-decks.base`       tokens, page defaults, and slide typography
 * - `@layer hono-decks.components` built-in components and viewer/presenter chrome
 * - runtime (unlayered)            mechanics the runtime depends on: slide
 *                                  stacking, transitions, step reveals, fitting,
 *                                  and print layout
 *
 * Base and component selectors are wrapped in `:where()` and live in layers, so
 * any unlayered CSS overrides them regardless of specificity: the deck theme,
 * CSS emitted by deck components, the router `style` option, `viewer.style`,
 * and host page styles. Runtime rules stay unlayered with their specificity, so
 * a theme rule such as `.slide{position:relative}` cannot break slide stacking.
 */
export const HONO_DECKS_LAYER_ORDER = "@layer hono-decks.base,hono-decks.components;";

/**
 * Assembles one stylesheet: the layer order, hono-decks CSS, the deck theme, and
 * application CSS, in that order. `@import`/`@charset` statements at the start of
 * the theme are hoisted to the top, where browsers honor them.
 */
export function composeStylesheet(input: { layers: string; theme?: string; app?: string }): string {
  const { statements, rest } = hoistStatements(input.theme ?? "");
  const theme = rest.trim();
  return `${statements.charset}${HONO_DECKS_LAYER_ORDER}${statements.imports}\n${input.layers}${theme ? `\n${theme}` : ""}${input.app ? `\n${input.app}` : ""}`;
}

function hoistStatements(css: string): { statements: { charset: string; imports: string }; rest: string } {
  let charset = "";
  let imports = "";
  let rest = css;
  for (;;) {
    rest = rest.replace(/^(?:\s|\/\*[\s\S]*?\*\/)+/, "");
    const match = /^@(charset|import)\b(?:[^;"']|"[^"]*"|'[^']*')*;/i.exec(rest);
    if (!match) break;
    if (match[1]!.toLowerCase() === "charset") charset ||= match[0];
    else imports += match[0];
    rest = rest.slice(match[0].length);
  }
  return { statements: { charset, imports }, rest };
}
