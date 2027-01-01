import { cp, mkdir } from "node:fs/promises";
import { build } from "esbuild";
import { exportDecks } from "hono-decks/node";

// The stable workspace never imports the preview runtime. Publish only the two demo assets.
await exportDecks({ cwd: process.cwd(), root: "decks", out: "dist", single: true });
await build({
  entryPoints: ["form.tsx"],
  bundle: true,
  minify: true,
  format: "esm",
  jsx: "automatic",
  jsxImportSource: "hono/jsx/dom",
  outfile: "dist/form.js",
});
await mkdir("../public/static/preview", { recursive: true });
for (const file of ["signals.html", "form.js"]) await cp("dist/" + file, "../public/static/preview/" + file);
