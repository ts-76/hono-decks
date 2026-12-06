import test from "node:test";
import assert from "node:assert/strict";
import { verifyPublisherBundles } from "./publisher-bundles.mjs";

await test("bundled sources must match the audited installed packages", () => {
  const files = new Map([
    [
      "node_modules/glob/dist/commonjs/index.min.js.map",
      JSON.stringify({ sources: ["../../node_modules/minimatch/src/index.ts"], sourcesContent: ["fixed source"] }),
    ],
    [
      "node_modules/minimatch/dist/commonjs/index.js.map",
      JSON.stringify({ sources: ["../../src/index.ts"], sourcesContent: ["fixed source"] }),
    ],
  ]);
  const inventory = [{ name: "minimatch", version: "11.0.10" }];
  assert.equal(verifyPublisherBundles(files, inventory), 1);
  assert.throws(() => verifyPublisherBundles(files, []), /not audited/);
  files.set(
    "node_modules/minimatch/dist/commonjs/index.js.map",
    JSON.stringify({ sources: ["../../src/index.ts"], sourcesContent: ["different source"] }),
  );
  assert.throws(() => verifyPublisherBundles(files, inventory), /differs/);
  assert.throws(() => verifyPublisherBundles(new Map(), inventory), /not inspected/);
});

await test("all tar bundles match the individual module maps by path and content", () => {
  const root = "node_modules/tar/dist";
  const sourceMap = (source, content) => JSON.stringify({ sources: [source], sourcesContent: [content] });
  const files = new Map([[root + "/commonjs/bytes.js.map", sourceMap("../../src/bytes.ts", "tar source")]]);
  for (const format of ["commonjs", "esm"]) {
    for (const directory of ["", "server/"]) {
      const bundle = `${root}/${format}/${directory}index.min.js`;
      files.set(bundle, "bundle");
      files.set(bundle + ".map", sourceMap(`../../${directory ? "../" : ""}src/bytes.ts`, "tar source"));
    }
  }
  const inventory = [{ name: "tar", version: "8.1.3" }];
  const serverBundle = root + "/esm/server/index.min.js";
  assert.equal(verifyPublisherBundles(files, inventory), 4);
  files.set(serverBundle + ".map", sourceMap("../../../src/other.ts", "tar source"));
  assert.throws(() => verifyPublisherBundles(files, inventory), /Bundled tar source differs/);
  files.set(serverBundle + ".map", sourceMap("../../../src/bytes.ts", "different source"));
  assert.throws(() => verifyPublisherBundles(files, inventory), /Bundled tar source differs/);
  files.delete(serverBundle);
  assert.throws(() => verifyPublisherBundles(files, inventory), /Missing tar bundle/);
});
