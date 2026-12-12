import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const smokeScript = join(repoRoot, "scripts", "smoke-package.mjs");
const versions = [
  ["^4.13.16", "^6.0.0"],
  ["^4.13.16", "^7.0.0"],
  ["^4.13.16", "^8.0.0"],
  ["5.0.2", "^8.0.0"],
];

for (const [honoVersion, viteVersion] of versions) {
  console.log(`\nRunning package smoke with Hono ${honoVersion} and Vite ${viteVersion}`);
  execFileSync(process.execPath, [smokeScript], {
    cwd: repoRoot,
    env: { ...process.env, HONO_DECKS_SMOKE_HONO_VERSION: honoVersion, HONO_DECKS_SMOKE_VITE_VERSION: viteVersion },
    stdio: "inherit",
  });
}
