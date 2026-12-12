import "./build-styles.mjs";
import { build, transform } from "esbuild";
import { writeFileSync, readFileSync } from "node:fs";
const result = await build({
  absWorkingDir: import.meta.dirname,
  entryPoints: ["browser/viewer.ts"],
  bundle: true,
  write: false,
  format: "iife",
  target: "es2022",
  legalComments: "none",
  supported: { "inline-script": false },
});
// The presentation runtime calls these helpers inside its existing closure.
const motion = await transform(readFileSync(new URL("./browser/motion.ts", import.meta.url), "utf8"), {
  loader: "ts",
  format: "iife",
  globalName: "slideMotion",
  target: "es2022",
  supported: { "inline-script": false },
});
writeFileSync(
  new URL("./src/server/viewer-bundle.js", import.meta.url),
  "export const motionScript=" +
    JSON.stringify(motion.code) +
    ";\nexport default " +
    JSON.stringify(result.outputFiles[0].text) +
    ";\n",
);
