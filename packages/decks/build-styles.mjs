import { readFileSync, writeFileSync } from "node:fs";
import { transform } from "esbuild";
import { compileSelectors } from "./styles/compile.ts";
import { PRESENTATION_DESIGN_WIDTH, PRESENTATION_DESIGN_HEIGHT } from "./src/renderer/design.ts";

const read = (name) => readFileSync(new URL(`./styles/${name}.css`, import.meta.url), "utf8");
const viewer = "[data-hono-decks-viewer]";
const embed = viewer + "[data-hono-decks-embed]";
const controls = read("controls");
const canvas = `:root{--hono-decks-width:${PRESENTATION_DESIGN_WIDTH}px;--hono-decks-height:${PRESENTATION_DESIGN_HEIGHT}px}`;

async function compile(name, css, scope = "") {
  const result = await transform(css, {
    sourcefile: name + ".css",
    loader: "css",
    minifyWhitespace: true,
    legalComments: "none",
    supported: { "inline-style": false },
  });
  if (result.warnings.length) throw new Error(JSON.stringify(result.warnings));
  return compileSelectors(result.code.trim(), scope);
}

async function buildControls(root) {
  // Runtime selectors use :scope explicitly. Layered defaults are scoped before :where().
  return compile("controls", controls.replaceAll(":scope", root), root === embed ? embed + " " : "");
}

const sheets = {
  presentation: await compile(
    "presentation",
    [
      ...["base", "layouts", "typography", "components", "warning"].map(read),
      canvas,
      ...["presentation", "transitions", "print"].map(read),
    ].join("\n"),
  ),
  viewer: (await buildControls(viewer)) + (await compile("viewer", read("viewer"))),
  embed: (await buildControls(embed)) + (await compile("embed", read("embed"))),
  externalEmbed: await compile("external-embed", read("external-embed")),
  presenter: await compile("presenter", read("presenter")),
  overview: await compile("overview", read("overview")),
  remote: await compile("remote", read("remote")),
  overflow: await compile("overflow", read("overflow")),
};

writeFileSync(
  new URL("./src/renderer/style-bundle.js", import.meta.url),
  Object.entries(sheets)
    .map(([name, css]) => `export const ${name}=${JSON.stringify(css)};\n`)
    .join(""),
);
