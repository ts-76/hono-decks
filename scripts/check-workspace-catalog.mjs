import { parse } from "yaml";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

// These examples install independently of the workspace. Minimal is also cloned by Deploy to Cloudflare.
const standaloneManifests = new Set(
  ["basic", "honox", "minimal", "ogp"].map((name) => join("examples", name, "package.json")),
);

const readManifest = (path) => JSON.parse(readFileSync(path, "utf8"));
const root = readManifest("package.json");
const { catalog, packages } = parse(readFileSync("pnpm-workspace.yaml", "utf8"));
const manifests = new Set([
  "package.json",
  ...packages.flatMap((pattern) => globSync(`${pattern}/package.json`, { exclude: ["**/node_modules/**"] })),
]);

for (const path of [...manifests].sort((a, b) => a.localeCompare(b))) {
  const manifest = path === "package.json" ? root : readManifest(path);
  const standalone = standaloneManifests.has(path);
  // Peer ranges describe the published package's supported versions.
  for (const field of ["dependencies", "devDependencies", "optionalDependencies"]) {
    for (const [dependency, specifier] of Object.entries(manifest[field] ?? {})) {
      if (!Object.hasOwn(catalog, dependency)) continue;
      const expected = standalone ? catalog[dependency] : "catalog:";
      if (standalone ? specifier === expected : specifier.startsWith("catalog:")) continue;
      console.error(`${path} ${field}.${dependency}: found ${specifier}, expected ${expected}`);
      process.exitCode = 1;
    }
  }
}
