import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./check-workspace-catalog.mjs", import.meta.url));
const vite = "npm:@voidzero-dev/vite-plus-core@8.4.0";
const catalog = { vite, "vite-plus": "1.9.0" };

function checkFixture(context, manifests) {
  const cwd = mkdtempSync(join(tmpdir(), "hono-decks-catalog-"));
  context.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    join(cwd, "pnpm-workspace.yaml"),
    JSON.stringify({ packages: ["packages/*", "examples/minimal"], catalog }),
  );
  for (const [directory, manifest] of Object.entries({
    ".": {},
    ...manifests,
  })) {
    mkdirSync(join(cwd, directory), { recursive: true });
    writeFileSync(join(cwd, directory, "package.json"), JSON.stringify(manifest));
  }
  return spawnSync(process.execPath, [script], { cwd, encoding: "utf8" });
}

void test("rejects hardcoded catalog dependencies in ordinary workspace manifests", (context) => {
  const result = checkFixture(context, {
    "packages/decks": { dependencies: { vite }, optionalDependencies: { "vite-plus": "^1.9.0" } },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /packages\/decks\/package\.json dependencies\.vite: .*expected catalog:/);
  assert.match(result.stderr, /optionalDependencies\.vite-plus: .*expected catalog:/);
});

void test("rejects stale pins and workspace-only references in a standalone example", (context) => {
  const result = checkFixture(context, {
    "examples/minimal": {
      devDependencies: { vite: "npm:@voidzero-dev/vite-plus-core@1.6.0", "vite-plus": "catalog:" },
    },
  });
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes(`found npm:@voidzero-dev/vite-plus-core@1.6.0, expected ${vite}`));
  assert.ok(result.stderr.includes("devDependencies.vite-plus: found catalog:, expected 1.9.0"));
});

void test("allows catalog references, matching standalone pins, uncataloged packages, and peer ranges", (context) => {
  const result = checkFixture(context, {
    "packages/decks": {
      devDependencies: { vite: "catalog:", hono: "4.13.23" },
      peerDependencies: { vite: "^6.0.0 || ^7.0.0 || ^8.0.0" },
    },
    "examples/minimal": { devDependencies: { ...catalog, wrangler: "4.171.1" } },
    "examples/void": { devDependencies: { vite: "8.3.5" } },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
});
