import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { appendFile, cp, mkdtemp, mkdir, readFile, writeFile, rm, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const adapter = process.env.VOID_HONO_PACKAGE;
const modern = !adapter && process.env.VOID_LEGACY !== "true";
const packageManager = process.env.CONSUMER_PACKAGE_MANAGER ?? "pnpm";
assert.ok(["npm", "pnpm"].includes(packageManager));
// Omit VOID_HONO_PACKAGE to verify the default public adapter selected by init.
const root = await mkdtemp(join(tmpdir(), "hono-decks-void-markdown-"));
const app = join(root, "app");
await cp(join(repo, "fixtures/void-markdown"), app, {
  recursive: true,
  filter: (path) =>
    !["node_modules", "dist", ".void", ".wrangler", ".cloudflare", ".hono-decks"].includes(basename(path)),
});
const run = (command, args, cwd = app) =>
  execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 20 * 1024 * 1024,
  });
const packed = JSON.parse(
  run("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", root], join(repo, "packages/decks")),
);
console.log(`Consumer: ${app}`);
const initialPackage = JSON.parse(await readFile(join(app, "package.json"), "utf8"));
if (packageManager === "npm") {
  delete initialPackage.packageManager;
  await rm(join(app, "pnpm-lock.yaml"));
  await rm(join(app, "pnpm-workspace.yaml"));
}
if (modern) {
  Object.assign(initialPackage.dependencies, { void: "1.21.1", hono: "4.13.28", vite: "8.4.6" });
}
if (adapter) initialPackage.dependencies.void = "1.2.1";
for (const name of ["markdown-exit", "yaml", "markdown-it-container", "@shikijs/transformers"])
  delete initialPackage.dependencies[name];
if (packageManager === "pnpm" && process.env.HONO_MARKDOWN_PACKAGE) {
  await appendFile(
    join(app, "pnpm-workspace.yaml"),
    `  '@ts-76/hono-markdown': ${JSON.stringify(`file:${resolve(process.env.HONO_MARKDOWN_PACKAGE)}`)}\n`,
  );
}
if (modern && packageManager === "pnpm")
  await appendFile(
    join(app, "pnpm-workspace.yaml"),
    "\nminimumReleaseAgeExclude:\n  - 'void-plugin-hono-jsx@0.14.0'\n",
  );
await writeFile(join(app, "package.json"), JSON.stringify(initialPackage, null, 2) + "\n");
try {
  run(
    packageManager,
    packageManager === "pnpm"
      ? ["add", "--ignore-scripts", join(root, packed[0].filename)]
      : [
          "install",
          "--ignore-scripts",
          "--no-audit",
          "--no-fund",
          ...(process.env.HONO_MARKDOWN_PACKAGE ? [resolve(process.env.HONO_MARKDOWN_PACKAGE)] : []),
          join(root, packed[0].filename),
        ],
  );
} catch (error) {
  console.error(error.stdout, error.stderr);
  throw error;
}
const require = createRequire(join(app, "package.json"));
const deckPackage = JSON.parse(await readFile(join(app, "node_modules/hono-decks/package.json"), "utf8"));
const cli = join(app, "node_modules/hono-decks", deckPackage.bin["hono-decks"]);
const originalPackage = await readFile(join(app, "package.json"), "utf8");
if (!process.env.HONO_MARKDOWN_PACKAGE)
  assert.equal(await readFile(join(app, "node_modules/markdown-exit/package.json"), "utf8").catch(() => null), null);
console.log(
  run(process.execPath, [
    cli,
    "init",
    "--framework",
    "void",
    "--install",
    ...(adapter
      ? ["--adapter", resolve(adapter)]
      : modern && process.env.VOID_LATEST === "true"
        ? ["--adapter", "void-plugin-hono-jsx@latest"]
        : []),
  ]),
);
const installedPackage = JSON.parse(await readFile(join(app, "package.json"), "utf8"));
assert.ok(installedPackage.dependencies["void-plugin-hono-jsx"]);
if (modern) {
  assert.ok(installedPackage.dependencies["@ts-76/hono-markdown"]);
  assert.ok(require.resolve("@ts-76/hono-markdown/compiler"));
  assert.ok(require.resolve("void-plugin-hono-jsx/markdown"));
  assert.throws(() => require.resolve("void-plugin-hono-jsx/markdown/compiler"));
} else if (!adapter) {
  assert.equal(installedPackage.dependencies["void-plugin-hono-jsx"], "^0.6.0");
  const installed = JSON.parse(await readFile(join(app, "node_modules/void-plugin-hono-jsx/package.json"), "utf8"));
  assert.match(installed.version, /^0\.6\./);
}
if (!modern && packageManager === "pnpm") {
  // The app declares only the host adapter; its isolated dependency is private.
  assert.equal(installedPackage.dependencies["@ts-76/hono-markdown"], undefined);
  assert.throws(() => require.resolve("@ts-76/hono-markdown"));
}
if (adapter) {
  for (const name of ["markdown-exit", "markdown-it-container"])
    assert.equal(installedPackage.dependencies?.[name] ?? installedPackage.devDependencies?.[name], undefined);
  const adapterRequire = createRequire(require.resolve("void-plugin-hono-jsx/markdown/compiler"));
  const commonRequire = createRequire(adapterRequire.resolve("@ts-76/hono-markdown/compiler"));
  assert.ok(commonRequire.resolve("markdown-exit"));
  assert.ok(commonRequire.resolve("markdown-it-container"));
} else if (!modern) assert.ok(require.resolve("markdown-exit"));
const settingsPath = join(app, "deck-settings.ts");
await writeFile(settingsPath, 'export const mountPath = "/slides";\n');
const configPath = join(app, "hono-decks.config.ts");
await writeFile(
  configPath,
  'import { mountPath } from "./deck-settings";\n' +
    (await readFile(configPath, "utf8")).replace('mountPath: "/decks"', "mountPath"),
);
assert.deepEqual(installedPackage.scripts, JSON.parse(originalPackage).scripts);
assert.equal(await readFile(join(app, "src/generated/decks.ts"), "utf8").catch(() => null), null);
// Cold build uses virtual Markdown and MDX modules without a preceding compile.
console.log(run(packageManager, ["run", "typecheck"]));
console.log(run(packageManager, ["run", "build"]));
const compile = () => run(process.execPath, [cli, "compile"]);
const sourcePath = join(app, "decks/demo/deck.md");
const source = await readFile(sourcePath, "utf8");
async function generatedSnapshot(dir) {
  const files = {};
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const [file, text] of Object.entries(await generatedSnapshot(path))) files[`${entry.name}/${file}`] = text;
    } else files[entry.name] = await readFile(path, "utf8");
  }
  return files;
}
assert.equal(await readFile(join(app, "src/generated/decks.ts"), "utf8").catch(() => null), null);
compile(); // Separate compatibility check: the CLI still writes files.
const stableOutput = await generatedSnapshot(join(app, "src/generated"));
const clientDir = join(app, "decks/legacy/components/client");
await mkdir(clientDir, { recursive: true });
await writeFile(join(clientDir, "index.tsx"), "export const Counter = ;");
await writeFile(sourcePath, source.replace("Markdown でスライドを書く", "Must not be published"));
assert.throws(compile);
assert.deepEqual(await generatedSnapshot(join(app, "src/generated")), stableOutput);
await rm(join(clientDir, "index.tsx"));
await writeFile(sourcePath, source);
compile();
const lastGood = await readFile(join(app, "src/generated/decks.ts"), "utf8");
for (const invalid of [
  "<script>window.bad = true;</script>\n# Bad",
  '<script>import Counter from "./Callout.tsx" with { island: "unknown" };</script>\n<Counter />',
  "---\ntitle: One\ntitle: Two\n---\n# Bad",
]) {
  await writeFile(sourcePath, invalid);
  assert.throws(compile, /Void Markdown compile failed/);
  assert.equal(await readFile(join(app, "src/generated/decks.ts"), "utf8"), lastGood);
}
await writeFile(sourcePath, source);
compile();
const generated = await readFile(join(app, "src/generated/decks.ts"), "utf8");
assert.match(generated, /Void Markdown Demo/);
assert.match(generated, /Legacy MDX/);
assert.match(generated, /発表者だけ/);
assert.match(await readFile(join(app, "src/generated/decks/demo/slide-0.js"), "utf8"), /MarkdownContext.Provider/);
try {
  console.log(run(packageManager, ["run", "build"]));
  console.log(run(packageManager, ["run", "typecheck"]));
} catch (error) {
  console.error(error.stdout, error.stderr);
  throw error;
}

async function assertBuildGraph(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await assertBuildGraph(path);
    else if (entry.name.endsWith(".js.map")) {
      const map = JSON.parse(await readFile(path, "utf8"));
      assert.ok(
        !map.sources.some((source) =>
          /(?:@mdx-js|remark-|markdown-exit|@shikijs|shiki\/|hono-pages\/src\/plugins|void-plugin-hono-jsx\/dist\/plugins)/.test(
            source.split("/node_modules/").at(-1),
          ),
        ),
        `Compiler in runtime graph: ${path}`,
      );
    }
  }
}
await assertBuildGraph(join(app, "dist"));

const { chromium } = require("playwright");
const browser = await chromium.launch({ headless: true, channel: "chromium" });
const evidence = {
  node: process.version,
  packageManager,
  commonDependencyIsolated: packageManager === "pnpm",
  root,
  failedBuildPreserved: true,
  compilerExcludedFromRuntime: true,
  initializedVoid: true,
  automaticDependencyInstall: true,
  packageScriptsUnchanged: true,
  coldBuildWithoutCompile: true,
  coldDevWithoutCompile: true,
  virtualModules: true,
  importedConfigMountChange: true,
  nonRootViteBase: "/dev-assets/",
  noGeneratedFilesDuringDev: true,
  modes: [],
};
async function check(mode, port) {
  if (mode === "dev") await rm(join(app, "src/generated"), { recursive: true, force: true });
  const server = spawn(
    packageManager,
    ["run", mode, ...(packageManager === "npm" ? ["--"] : []), "--port", String(port), "--strictPort"],
    {
      cwd: app,
      env: { ...process.env, VOID_INSPECTOR_PORT: process.env.VOID_INSPECTOR_PORT ?? "false" },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    },
  );
  let log = "";
  async function waitForWorkerReload() {
    // The Vite worker reload can outlive the first successful response.
    // Wait for compilation and worker reload output to settle before opening
    // a new document for the independent viewer test.
    let lastLog = log;
    let quietMs = 0;
    for (let attempt = 0; attempt < 150 && quietMs < 800; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (log === lastLog) quietMs += 100;
      else {
        lastLog = log;
        quietMs = 0;
      }
    }
    assert.ok(quietMs >= 800, "Vite worker did not settle after restoring the fixture");
  }
  server.stdout.on("data", (chunk) => {
    log += chunk;
  });
  server.stderr.on("data", (chunk) => {
    log += chunk;
  });
  const origin = `http://127.0.0.1:${port}`;
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    let ready = false;
    for (let i = 0; i < 160; i++) {
      if (server.exitCode !== null) throw new Error(log);
      try {
        if ((await fetch(origin + "/slides")).ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    assert.ok(ready, log);
    await page.goto(origin + "/slides/welcome/render");
    assert.match(await page.textContent("body"), /Edit decks\/welcome\/deck.md/);
    await page.keyboard.press("ArrowRight");
    await page.locator('[data-hono-md-mounted="true"] button').waitFor();
    const sampleCounter = page.getByRole("button", { name: "Count: 0", exact: true });
    await sampleCounter.waitFor();
    await sampleCounter.click();
    await page.getByRole("button", { name: "Count: 1", exact: true }).waitFor();
    if (mode === "dev") {
      const welcomePath = join(app, "decks/welcome/deck.md");
      const welcomeSource = await readFile(welcomePath, "utf8");
      const withoutIsland = welcomeSource
        .replace(/<script>[\s\S]*?<\/script>\n/, "")
        .replace("<Counter />", "Island removed");
      assert.notEqual(withoutIsland, welcomeSource);
      await page.evaluate(() => {
        window.__liveUpdateTestMarker = 40;
      });
      try {
        await writeFile(welcomePath, withoutIsland);
        await page.getByText("Island removed", { exact: true }).waitFor({ timeout: 20000 });
        assert.equal(await page.evaluate(() => window.__liveUpdateTestMarker), 40);
        await writeFile(welcomePath, welcomeSource);
        await page.getByRole("button", { name: "Count: 0", exact: true }).waitFor({ timeout: 20000 });
        assert.equal(await page.evaluate(() => window.__liveUpdateTestMarker), 40);
        await page.getByRole("button", { name: "Count: 0", exact: true }).click();
        await page.getByRole("button", { name: "Count: 1", exact: true }).waitFor();
      } finally {
        await writeFile(welcomePath, welcomeSource);
      }
    }
    if (mode === "dev") {
      // Simulate an adapter that hydrates initially but does not provide the
      // optional live hydrator. The inserted island must force a safe reload.
      const welcomePath = join(app, "decks/welcome/deck.md");
      const welcomeSource = await readFile(welcomePath, "utf8");
      const unsupportedPage = await context.newPage();
      await unsupportedPage.addInitScript(() => {
        let runtime;
        Object.defineProperty(window, "__honoDecksLive", {
          configurable: true,
          get: () => runtime,
          set(value) {
            value.registerHydrator = () => {};
            runtime = value;
          },
        });
      });
      try {
        await unsupportedPage.goto(origin + "/slides/welcome/render?slide=2&step=0");
        await unsupportedPage.locator('[data-hono-md-mounted="true"] button').waitFor();
        await unsupportedPage.evaluate(() => {
          window.__unsupportedMarker = 45;
        });
        const addedIsland = welcomeSource.replace("<Counter />", '<Counter />\n\n<Counter label="added" />');
        assert.notEqual(addedIsland, welcomeSource);
        await writeFile(welcomePath, addedIsland);
        await unsupportedPage.waitForFunction(
          () =>
            window.__unsupportedMarker === undefined &&
            document.querySelectorAll('[data-hono-md-mounted="true"]').length === 2,
          null,
          { timeout: 20000 },
        );
        assert.match(unsupportedPage.url(), /slide=2&step=0/);
      } finally {
        await writeFile(welcomePath, welcomeSource);
        await unsupportedPage.close();
      }
      await page.waitForFunction(() => document.querySelectorAll("[data-hono-md-island]").length === 1, null, {
        timeout: 20000,
      });
    }
    assert.equal((await fetch(origin + "/outside-slides")).status, 404);
    for (const suffix of ["/render", "/print", "/presenter"]) {
      const response = await fetch(origin + "/slides/demo" + suffix);
      assert.equal(response.status, 200, suffix);
      const html = await response.text();
      assert.match(html, /Markdown/);
    }
    await page.goto(origin + "/slides/demo/render");
    assert.equal(await page.locator("section[data-slide-index]").count(), 2);
    assert.equal(await page.locator(".demo-callout").getAttribute("data-context-title"), "Void Markdown Demo");
    assert.match(await page.locator(".demo-callout strong").last().textContent(), /TSX/);
    assert.equal(await page.locator(".shiki").count(), 1);
    assert.equal(await page.locator(".custom-block.tip").count(), 1);
    assert.equal((await fetch(origin + "/slides/demo/assets/logo.svg")).status, 200);
    await page.keyboard.press("ArrowRight");
    await page.locator('section[data-slide-index="1"][data-slide-state="active"]').waitFor();
    const copy = page.locator("button.copy");
    await copy.scrollIntoViewIfNeeded();
    await copy.click();
    await page.waitForFunction(() => document.querySelector("button.copy")?.classList.contains("copied"));
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'const message = "Hono Markdown";');
    if (mode === "dev") {
      assert.equal(
        await page.locator('script[src$="@vite/client"]').first().getAttribute("src"),
        "/dev-assets/@vite/client",
      );
      // Void routes module requests by fetch destination. Verify the script response.
      const viteClient = await fetch(origin + "/dev-assets/@vite/client", { headers: { "Sec-Fetch-Dest": "script" } });
      assert.equal(viteClient.status, 200);
      assert.match(viteClient.headers.get("content-type") ?? "", /javascript/);
      await writeFile(sourcePath, source.replace("Markdown でスライドを書く", "更新した Markdown スライド"));
      await page.waitForFunction(() => document.body.textContent?.includes("更新した Markdown スライド"), null, {
        timeout: 20000,
      });
      const transient = join(app, "decks/transient.md");
      await writeFile(transient, "# Added Markdown deck");
      await page.waitForFunction(async () => (await fetch("/slides/transient/render")).ok, null, { timeout: 20000 });
      await rm(transient);
      await page.waitForFunction(async () => (await fetch("/slides/transient/render")).status === 404, null, {
        timeout: 20000,
      });
      await writeFile(sourcePath, source);
      await page.waitForFunction(() => document.body.textContent?.includes("Markdown でスライドを書く"), null, {
        timeout: 20000,
      });
    }
    await page.waitForFunction(
      () => document.querySelector('section[data-slide-index="0"]')?.getAttribute("data-slide-state") === "inactive",
    );
    await page.screenshot({ path: join(root, `${mode}-desktop.png`) });
    await page.goto(origin + "/slides/legacy/render");
    assert.match(await page.textContent("body"), /Existing MDX still works/);
    for (const [slug, expected, other] of [
      ["collision-one", "Void collision body", "MDX collision body"],
      ["collision_one", "MDX collision body", "Void collision body"],
    ]) {
      await page.goto(origin + `/slides/${slug}/render`);
      const heading = await page.locator("h1").textContent();
      assert.equal(heading, expected);
      assert.ok(!heading.includes(other));
    }
    await page.goto(origin + "/slides/interactive/render");
    const first = page.locator('[data-md-counter="first"]');
    const second = page.locator('[data-md-counter="second"]');
    await page.locator('[data-hono-md-mounted="true"] [data-md-counter="first"]').waitFor();
    assert.equal(await first.getAttribute("data-context-title"), "Interactive Markdown");
    assert.equal(await first.getAttribute("data-context-heading"), "Interactive first slide");
    assert.equal(await first.evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(12, 34, 56)");
    await first.click();
    assert.equal(await first.textContent(), "first: 3");
    assert.equal(await second.textContent(), "second: 7");
    await page.locator('[data-hono-md-mounted="true"] [data-md-counter="idle"]').waitFor();
    await page.locator('[data-hono-md-mounted="true"] [data-md-counter="media"]').waitFor();
    assert.equal(
      await page.locator('[data-md-counter="visible"]').evaluate((el) => el.parentElement.dataset.honoMdMounted),
      undefined,
    );
    await page.locator("h1").first().click();
    await page.keyboard.press("ArrowRight");
    await page.locator('section[data-slide-index="1"][data-slide-state="active"]').waitFor();
    const visible = page.locator('[data-hono-md-mounted="true"] [data-md-counter="visible"]');
    await visible.waitFor();
    await visible.click();
    assert.equal(await visible.textContent(), "visible: 5");
    assert.equal(await visible.getAttribute("data-context-title"), "Second interactive slide");
    const printHtml = await fetch(origin + "/slides/interactive/print").then((r) => r.text());
    assert.match(printHtml, /data-hono-md-island/);
    assert.match(printHtml, /md-counter/);
    const staticHtml = await fetch(origin + "/slides/collision-one/render").then((r) => r.text());
    assert.ok(!staticHtml.includes("/_assets/client"));
    await page.goto(origin + "/slides/interactive/print");
    assert.equal(
      await page.locator('[data-md-counter="first"]').evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(12, 34, 56)",
    );
    if (mode === "dev") {
      // Keep the earlier render page from consuming this separate test's
      // edits while it is being replaced by the next presenter navigation.
      await page.goto(origin + "/slides");
      const deferredPath = join(app, "decks/interactive/deck.md");
      const deferredSource = await readFile(deferredPath, "utf8");
      const deferredPage = await context.newPage();
      await deferredPage.setViewportSize({ width: 390, height: 844 });
      await deferredPage.addInitScript(() => {
        let nextId = 0;
        const callbacks = new Map();
        window.requestIdleCallback = (callback) => {
          const id = ++nextId;
          callbacks.set(id, callback);
          return id;
        };
        window.cancelIdleCallback = (id) => callbacks.delete(id);
        window.__runDeferredIdle = () => {
          const pending = [...callbacks.values()];
          callbacks.clear();
          pending.forEach((callback) => callback({ didTimeout: false, timeRemaining: () => 50 }));
        };
      });
      try {
        await deferredPage.goto(origin + "/slides/interactive/render");
        const firstDeferred = deferredPage.locator('[data-hono-md-mounted="true"] [data-md-counter="first"]');
        await firstDeferred.waitFor();
        await firstDeferred.click();
        assert.equal(await firstDeferred.textContent(), "first: 3");
        for (const label of ["idle", "media", "visible"]) {
          assert.equal(
            await deferredPage
              .locator(`[data-md-counter="${label}"]`)
              .evaluate((element) => element.parentElement.dataset.honoMdMounted),
            undefined,
          );
        }
        await deferredPage.evaluate(() => {
          window.__deferredMarker = 60;
          window.__observedSlides = Array.from(document.querySelectorAll(".slide"));
        });
        const deferredEdit = deferredSource.replace(
          "# Interactive first slide",
          "# Interactive first slide\n\nDeferred edit",
        );
        await writeFile(deferredPath, deferredEdit);
        await deferredPage.getByText("Deferred edit", { exact: true }).waitFor({ timeout: 20000 });
        assert.equal(await deferredPage.evaluate(() => window.__deferredMarker), 60);
        assert.equal(
          await deferredPage.evaluate(() =>
            window.__observedSlides.every((slide, index) => slide === document.querySelectorAll(".slide")[index]),
          ),
          true,
        );
        assert.equal(await firstDeferred.textContent(), "first: 3");
        await deferredPage.evaluate(() => window.__runDeferredIdle());
        const idleCounter = deferredPage.locator('[data-hono-md-mounted="true"] [data-md-counter="idle"]');
        await idleCounter.waitFor({ timeout: 10000 });
        await idleCounter.click();
        assert.equal(await idleCounter.textContent(), "idle: 1");
        await deferredPage.setViewportSize({ width: 1280, height: 800 });
        const mediaCounter = deferredPage.locator('[data-hono-md-mounted="true"] [data-md-counter="media"]');
        await mediaCounter.waitFor({ timeout: 10000 });
        await mediaCounter.click();
        assert.equal(await mediaCounter.textContent(), "media: 1");
        await deferredPage.locator("h1").first().click();
        await deferredPage.keyboard.press("ArrowRight");
        const visibleCounter = deferredPage.locator('[data-hono-md-mounted="true"] [data-md-counter="visible"]');
        await visibleCounter.waitFor({ timeout: 10000 });
        await visibleCounter.click();
        assert.equal(await visibleCounter.textContent(), "visible: 5");

        // A still-pending observer cannot follow its island across slides.
        // Verify the documented fallback and restored position in a real page.
        await deferredPage.setViewportSize({ width: 390, height: 844 });
        await deferredPage.goto(origin + "/slides/interactive/render");
        await deferredPage.locator('[data-hono-md-mounted="true"] [data-md-counter="first"]').waitFor();
        assert.equal(
          await deferredPage
            .locator('[data-md-counter="visible"]')
            .evaluate((element) => element.parentElement.dataset.honoMdMounted),
          undefined,
        );
        await deferredPage.evaluate(() => {
          window.__deferredMarker = 61;
        });
        const moved = deferredEdit
          .replace('<Later label="visible" initial="4" />', "")
          .replace(
            '<Counter label="first" initial="2" />',
            '<Later label="visible" initial="4" />\n<Counter label="first" initial="2" />',
          );
        assert.notEqual(moved, deferredEdit);
        await writeFile(deferredPath, moved);
        await deferredPage.waitForFunction(
          () =>
            window.__deferredMarker === undefined &&
            document
              .querySelector('[data-md-counter="visible"]')
              ?.closest(".slide")
              ?.getAttribute("data-slide-index") === "0",
          null,
          { timeout: 20000 },
        );
        assert.match(deferredPage.url(), /slide=1&step=0/);
      } finally {
        await writeFile(deferredPath, deferredSource);
        await deferredPage.close();
      }
      await waitForWorkerReload();
      await page.waitForFunction(
        async () => {
          const response = await fetch("/slides/interactive/render");
          if (!response.ok) return false;
          const doc = new DOMParser().parseFromString(await response.text(), "text/html");
          return (
            !doc.body.textContent?.includes("Deferred edit") &&
            doc.querySelector('[data-md-counter="visible"]')?.closest(".slide")?.getAttribute("data-slide-index") ===
              "1"
          );
        },
        null,
        { timeout: 20000 },
      );
    }
    await page.goto(origin + "/slides/interactive/presenter");
    const presenterFrame = page.frameLocator("iframe").first();
    await presenterFrame.locator('[data-md-counter="first"]').waitFor();
    assert.equal(
      await presenterFrame.locator('[data-md-counter="first"]').getAttribute("data-context-title"),
      "Interactive Markdown",
    );
    await page.goto(origin + "/slides/interactive");
    const viewerFrame = page.frameLocator("iframe").first();
    const viewerCounter = viewerFrame.locator('[data-hono-md-mounted="true"] [data-md-counter="first"]');
    await viewerCounter.waitFor();
    const viewerDocument = page.frames().find((frame) => frame.url().includes("/slides/interactive/render"));
    assert.ok(viewerDocument);
    await viewerDocument.waitForFunction(
      () =>
        document.querySelector('[data-md-counter="visible"]')?.closest(".slide")?.getAttribute("data-slide-index") ===
        "1",
      null,
      { timeout: 20000 },
    );
    await viewerCounter.click();
    assert.equal(await viewerCounter.textContent(), "first: 3");
    if (mode === "dev") {
      const interactivePath = join(app, "decks/interactive/deck.md");
      const interactiveSource = await readFile(interactivePath, "utf8");
      const currentFrame = page.frames().find((frame) => frame.url().includes("/slides/interactive/render"));
      assert.ok(currentFrame);
      await currentFrame.evaluate(() => {
        window.__liveUpdateTestMarker = 41;
      });
      const renamed = interactiveSource
        .replace("# Interactive first slide", "# Edited first slide")
        .replace('label="first" initial="2"', 'label="renamed" initial="2"');
      try {
        await writeFile(interactivePath, renamed);
        const renamedCounter = viewerFrame.locator('[data-hono-md-mounted="true"] [data-md-counter="renamed"]');
        await renamedCounter.waitFor({ timeout: 20000 });
        assert.equal(await renamedCounter.textContent(), "renamed: 3");
        assert.equal(await renamedCounter.getAttribute("data-context-heading"), "Edited first slide");
        assert.equal(await currentFrame.evaluate(() => window.__liveUpdateTestMarker), 41);
        const reordered = renamed.replace(
          '<Counter label="renamed" initial="2" />\n<Counter label="second" initial="7" />',
          '<Counter label="second" initial="7" />\n<Counter label="renamed" initial="2" />\n<Counter label="added" initial="9" />',
        );
        assert.notEqual(reordered, renamed);
        await writeFile(interactivePath, reordered);
        const added = viewerFrame.locator('[data-hono-md-mounted="true"] [data-md-counter="added"]');
        await added.waitFor({ timeout: 20000 });
        assert.equal(await renamedCounter.textContent(), "renamed: 3");
        assert.equal(await viewerFrame.locator('[data-md-counter="second"]').textContent(), "second: 7");
        await added.click();
        assert.equal(await added.textContent(), "added: 10");
        assert.equal(await currentFrame.evaluate(() => window.__liveUpdateTestMarker), 41);
        await writeFile(interactivePath, reordered.replace('<Counter label="second" initial="7" />\n', ""));
        await viewerFrame.locator('[data-md-counter="second"]').waitFor({ state: "detached", timeout: 20000 });
        assert.equal(await renamedCounter.textContent(), "renamed: 3");
        assert.equal(await added.textContent(), "added: 10");
        assert.equal(await currentFrame.evaluate(() => window.__liveUpdateTestMarker), 41);
      } finally {
        await writeFile(interactivePath, interactiveSource);
      }
      await viewerFrame.locator('[data-hono-md-mounted="true"] [data-md-counter="first"]').waitFor({ timeout: 20000 });
    }
    await page.goto(origin + "/slides/another/render");
    const another = page.locator('[data-hono-md-mounted="true"] [data-md-counter="another"]');
    await another.waitFor();
    assert.equal(await another.getAttribute("data-context-title"), "Another deck context");
    await another.click();
    assert.equal(await another.textContent(), "another: 11");
    if (mode === "dev") {
      const legacyPath = join(app, "decks/legacy/deck.mdx");
      const legacySource = await readFile(legacyPath, "utf8");
      const components = join(app, "decks/legacy/components");
      await mkdir(join(components, "client"), { recursive: true });
      await writeFile(
        join(components, "index.tsx"),
        "export const Counter = { client: true, component(p) { return <button>{p.label}: 0</button>; } };",
      );
      await writeFile(
        join(components, "client/index.tsx"),
        '/** @jsxImportSource hono/jsx/dom */ import { useState, useEffect } from "hono/jsx/dom"; export function Counter(p) { const [n, setN] = useState(0); useEffect(() => () => { window.removedLabels = (window.removedLabels || []).concat(p.label); }, []); return <button data-client-counter={p.label} onClick={() => setN(n + 1)}>{p.label}: {n}</button>; }',
      );
      const legacyWith = (items) => legacySource + "\n" + items.join("\n\n") + "\n";
      const first = '<Counter label="First" />';
      const second = '<Counter label="Second" />';
      try {
        await writeFile(legacyPath, legacyWith([first]));
        await page.waitForFunction(
          async () => {
            // The server page can be ready before the bundle that hydrates it.
            const [html, client] = await Promise.all(
              ["/slides/legacy/render", "/slides/_assets/client"].map(async (path) => (await fetch(path)).text()),
            );
            return html.includes("data-hono-decks-island") && client.includes("data-client-counter");
          },
          null,
          { timeout: 20000 },
        );
        await page.goto(origin + "/slides/legacy/render");
        // The SSR button has identical text but no click handler until the client renders.
        await page.locator('[data-client-counter="First"]').click();
        await page.getByText("First: 1", { exact: true }).waitFor();
        await page.evaluate(() => {
          window.__liveUpdateTestMarker = 42;
        });
        await writeFile(legacyPath, legacyWith([first.replace("First", "Renamed")]));
        await page.getByText("Renamed: 1", { exact: true }).waitFor({ timeout: 20000 });
        assert.equal(await page.evaluate(() => window.__liveUpdateTestMarker), 42);
        await writeFile(legacyPath, legacyWith([first.replace("First", "Renamed"), second]));
        await page.getByText("Second: 0", { exact: true }).waitFor({ timeout: 20000 });
        await page.locator('[data-client-counter="Second"]').click();
        await page.getByText("Second: 1", { exact: true }).waitFor();
        await writeFile(legacyPath, legacyWith([second]));
        await page.getByText("Renamed: 1", { exact: true }).waitFor({ state: "detached", timeout: 20000 });
        await page.waitForFunction(() => window.removedLabels?.includes("First"));
        assert.equal(await page.evaluate(() => window.__liveUpdateTestMarker), 42);
        assert.equal(await page.getByText("Second: 1", { exact: true }).count(), 1);

        // Two identical islands cannot be safely distinguished: reload rather
        // than attaching the first instance's state to an arbitrary position.
        await writeFile(legacyPath, legacyWith([second, second]));
        await page.waitForFunction(
          () =>
            window.__liveUpdateTestMarker === undefined &&
            document.querySelectorAll("[data-hono-decks-island]").length === 2,
          null,
          { timeout: 20000 },
        );
        assert.equal(await page.getByText("Second: 0", { exact: true }).count(), 2);
        assert.match(page.url(), /slide=1&step=0/);
        await writeFile(legacyPath, legacyWith([second]));
        await page.waitForFunction(() => document.querySelectorAll("[data-hono-decks-island]").length === 1, null, {
          timeout: 20000,
        });

        // A registered hydrator that fails must cause a full-page fallback.
        await page.evaluate(() => {
          window.__liveUpdateTestMarker = 43;
          window.__honoDecksLive.registerHydrator(() => {
            throw new Error("test initialization failure");
          });
        });
        await writeFile(legacyPath, legacyWith([second, first]));
        await page.waitForFunction(
          () =>
            window.__liveUpdateTestMarker === undefined &&
            document.querySelectorAll("[data-hono-decks-island]").length === 2,
          null,
          { timeout: 20000 },
        );
        await page.getByText("First: 0", { exact: true }).waitFor();
        assert.match(page.url(), /slide=1&step=0/);

        // Fetch errors and invalid HTML fall back to a document navigation.
        for (const failure of ["network", "invalid-html"]) {
          const routePattern = "**/slides/legacy/render**";
          const failFetch = (route) =>
            route.request().resourceType() !== "fetch"
              ? route.continue()
              : failure === "network"
                ? route.abort("failed")
                : route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>invalid</body></html>" });
          await page.route(routePattern, failFetch);
          await page.evaluate(() => {
            window.__liveUpdateTestMarker = 44;
          });
          try {
            await writeFile(legacyPath, legacyWith([second, first]) + `\nFallback ${failure}\n`);
            await page.waitForFunction(
              (text) => window.__liveUpdateTestMarker === undefined && document.body.textContent?.includes(text),
              `Fallback ${failure}`,
              { timeout: 20000 },
            );
            assert.match(page.url(), /slide=1&step=0/);
          } finally {
            await page.unroute(routePattern, failFetch);
          }
        }

        const presentationSource =
          legacySource +
          "\n---\n\n# Projection slide\n\n<Fire>Reveal</Fire>\n\n" +
          second +
          "\n\nPresentation before update\n";
        await writeFile(legacyPath, presentationSource);
        await page.getByText("Projection slide", { exact: true }).waitFor({ state: "attached", timeout: 20000 });
        await page.goto(origin + "/slides/legacy/presenter?slide=2&step=1");
        await page.frameLocator("iframe").first().getByText("Second: 0", { exact: true }).waitFor();
        const presentation = page.frames().find((frame) => frame.url().includes("/slides/legacy/presentation"));
        assert.ok(presentation);
        await presentation.getByText("Second: 0", { exact: true }).waitFor();
        await presentation.waitForURL(/slide=2&step=1/);
        const popupPromise = page.waitForEvent("popup");
        await page.locator('[data-action="openProjection"]').click();
        const projection = await popupPromise;
        try {
          await projection.waitForLoadState("domcontentloaded");
          await projection.getByText("Second: 0", { exact: true }).waitFor();
          await projection.waitForURL(/slide=2&step=1/);
          await page.evaluate(() => {
            window.__presenterMarker = 50;
          });
          await presentation.evaluate(() => {
            window.__frameMarker = 51;
          });
          await projection.evaluate(() => {
            window.__projectionMarker = 52;
          });
          await writeFile(
            legacyPath,
            presentationSource.replace("Presentation before update", "Presentation after update"),
          );
          await presentation.getByText("Presentation after update", { exact: true }).waitFor({ timeout: 20000 });
          await projection.getByText("Presentation after update", { exact: true }).waitFor({ timeout: 20000 });
          assert.equal(await page.evaluate(() => window.__presenterMarker), 50);
          assert.equal(await presentation.evaluate(() => window.__frameMarker), 51);
          assert.equal(await projection.evaluate(() => window.__projectionMarker), 52);
          await page.locator('[data-action="previous"]').click();
          await presentation.waitForURL(/slide=2&step=0/);
          await projection.waitForURL(/slide=2&step=0/);
          await page.locator('[data-action="next"]').click();
          await presentation.waitForURL(/slide=2&step=1/);
          await projection.waitForURL(/slide=2&step=1/);

          // A failed update at a non-zero step must restore the exact state and
          // preserve the presenter's connection to the independent projection.
          const presentationRoute = "**/slides/legacy/presentation**";
          const failPresentationFetch = (route) =>
            route.request().resourceType() === "fetch"
              ? route.fulfill({ status: 503, body: "unavailable" })
              : route.continue();
          await page.route(presentationRoute, failPresentationFetch);
          try {
            await presentation.evaluate(() => {
              window.__frameMarker = 53;
            });
            await writeFile(
              legacyPath,
              presentationSource.replace("Presentation before update", "Presentation after failed fetch"),
            );
            await presentation
              .getByText("Presentation after failed fetch", { exact: true })
              .waitFor({ timeout: 20000 });
            assert.equal(await presentation.evaluate(() => window.__frameMarker), undefined);
            assert.equal(await page.evaluate(() => window.__presenterMarker), 50);
            assert.match(presentation.url(), /slide=2&step=1/);
            await projection.getByText("Presentation after failed fetch", { exact: true }).waitFor({ timeout: 20000 });
            assert.match(projection.url(), /slide=2&step=1/);
          } finally {
            await page.unroute(presentationRoute, failPresentationFetch);
          }
          await presentation.evaluate(() => {
            window.__frameMarker = 51;
          });

          // Option A: editing client code reloads both presentation documents,
          // retaining slide and step while resetting their independent island state.
          await presentation.locator('[data-client-counter="Second"]').click();
          await presentation.getByText("Second: 1", { exact: true }).waitFor();
          await projection.locator('[data-client-counter="Second"]').click();
          await projection.getByText("Second: 1", { exact: true }).waitFor();
          const clientPath = join(components, "client/index.tsx");
          const clientSource = await readFile(clientPath, "utf8");
          assert.ok(clientSource.includes("{p.label}: {n}"));
          await writeFile(clientPath, clientSource.replace("{p.label}: {n}", "Updated {p.label}: {n}"));
          await presentation.getByText("Updated Second: 0", { exact: true }).waitFor({ timeout: 20000 });
          await projection.getByText("Updated Second: 0", { exact: true }).waitFor({ timeout: 20000 });
          assert.equal(await page.evaluate(() => window.__presenterMarker), 50);
          assert.equal(await presentation.evaluate(() => window.__frameMarker), undefined);
          assert.equal(await projection.evaluate(() => window.__projectionMarker), undefined);
          assert.match(presentation.url(), /slide=2&step=1/);
          assert.match(projection.url(), /slide=2&step=1/);
          await page.locator('[data-action="previous"]').click();
          await presentation.waitForURL(/slide=2&step=0/);
          await projection.waitForURL(/slide=2&step=0/);
        } finally {
          await projection.close();
        }
      } finally {
        await writeFile(legacyPath, legacySource);
        await rm(components, { recursive: true, force: true });
      }
      await waitForWorkerReload();
    }
    await page.goto(origin + "/slides/interactive/render");
    if (mode === "dev") {
      await page.locator('[data-hono-md-mounted="true"] [data-md-counter="first"]').waitFor();
      const counterFile = join(app, "decks/interactive/Counter.tsx");
      const counterSource = await readFile(counterFile, "utf8");
      await writeFile(counterFile, counterSource.replace("{label}: {count}", "Updated {label}: {count}"));
      await page.waitForFunction(() => document.body.textContent?.includes("Updated first: 2"), null, {
        timeout: 20000,
      });
      await writeFile(counterFile, counterSource);
      await page.waitForFunction(
        () => document.body.textContent?.includes("first: 2") && !document.body.textContent?.includes("Updated first"),
        null,
        { timeout: 20000 },
      );
    }
    if (mode === "dev") {
      await page.goto(origin + "/slides/welcome");
      await page.frameLocator("iframe").first().locator(".slide").first().waitFor({ state: "attached" });
      const viewerDocument = page.frames().find((frame) => frame.url().includes("/slides/welcome/render"));
      assert.ok(viewerDocument);
      await viewerDocument.evaluate(() => window.__honoDecksPresentationRuntime.command("goTo", 1, 0));
      const viewerIsland = viewerDocument.getByRole("button", { name: "Count: 0", exact: true });
      await viewerIsland.waitFor();
      await viewerIsland.click();
      await viewerDocument.getByRole("button", { name: "Count: 1", exact: true }).waitFor();
      await page.evaluate(() => {
        window.__viewerMarker = 70;
      });
      await viewerDocument.evaluate(() => {
        window.__frameMarker = 71;
      });
      const welcomeComponent = join(app, "decks/welcome/Counter.tsx");
      const welcomeComponentSource = await readFile(welcomeComponent, "utf8");
      const changed = welcomeComponentSource.replace("Count: {count}", "Updated Count: {count}");
      assert.notEqual(changed, welcomeComponentSource);
      try {
        await writeFile(welcomeComponent, changed);
        await viewerDocument.getByRole("button", { name: "Updated Count: 0", exact: true }).waitFor({ timeout: 20000 });
        assert.equal(await page.evaluate(() => window.__viewerMarker), 70);
        assert.equal(await viewerDocument.evaluate(() => window.__frameMarker), undefined);
        assert.match(viewerDocument.url(), /slide=2&step=0/);
        assert.match(page.url(), /slide=2&step=0/);
      } finally {
        await writeFile(welcomeComponent, welcomeComponentSource);
      }
      await viewerDocument.getByRole("button", { name: "Count: 0", exact: true }).waitFor({ timeout: 20000 });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origin + "/slides/interactive/render");
    await page.locator('[data-hono-md-mounted="true"] [data-md-counter="first"]').waitFor();
    assert.equal(
      await page.locator('[data-md-counter="media"]').evaluate((el) => el.parentElement.dataset.honoMdMounted),
      undefined,
    );
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator('[data-hono-md-mounted="true"] [data-md-counter="media"]').waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origin + "/slides/demo");
    assert.equal((await page.locator("iframe").count()) > 0, true);
    const frame = page.frameLocator("iframe").first();
    await frame.locator('section[data-slide-index="0"][data-slide-state="active"]').waitFor();
    await page.screenshot({ path: join(root, `${mode}-mobile.png`) });
    if (mode === "dev") {
      for (const [mount, oldMount] of [
        ["/talks/archive", "/slides"],
        ["/slides", "/talks/archive"],
      ]) {
        // Detach the previous mount's Vite client before restarting the server.
        // Its reconnect can otherwise reload the page during the next navigation.
        await page.goto("about:blank");
        const restartOffset = log.length;
        await writeFile(settingsPath, `export const mountPath = ${JSON.stringify(mount)};\n`);
        for (let attempt = 0; attempt < 200 && !log.slice(restartOffset).includes("server restarted"); attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assert.ok(log.slice(restartOffset).includes("server restarted"), log);
        assert.equal((await fetch(origin + oldMount + "/demo/render")).status, 404);
        const response = await fetch(origin + mount + "/demo/render");
        assert.equal(response.status, 200);
        assert.match(await response.text(), new RegExp(mount + "/demo/assets/logo.svg"));
        await waitForWorkerReload();
        const legacy = await page.goto(origin + mount + "/legacy/render");
        assert.equal(legacy?.status(), 200);
        assert.match(await page.textContent("body"), /Existing MDX still works/);
      }
    }
    assert.deepEqual(errors, []);
    assert.equal(await readFile(join(app, "src/generated/decks.ts"), "utf8").catch(() => null), null);
    evidence.modes.push({
      mode,
      surfaces: ["viewer", "render", "print", "presenter"],
      slides: 2,
      copy: true,
      context: true,
      legacyMdx: true,
      distinctMixedFormatSlugs: true,
      markdownIslands: ["load", "visible", "idle", "media"],
      islandCssAndContext: true,
      ...(mode === "dev"
        ? {
            hmr: ["edit", "add", "remove"],
            deferredUpdates: ["visible", "idle", "media"],
            fallbacks: [
              "ambiguous-identity",
              "pending-move",
              "unsupported-hydrator",
              "fetch-failure",
              "invalid-html",
              "hydrator-failure",
              "client-code",
            ],
            fallbackRetainsSlideAndStep: true,
            presenterAndProjectionStaySynchronized: true,
          }
        : {}),
    });
  } catch (error) {
    await writeFile(
      join(root, `${mode}-failure.json`),
      JSON.stringify(
        {
          error: String(error),
          errors,
          buttons: await page
            .locator("[data-md-counter]")
            .allTextContents()
            .catch(() => []),
          url: page.url(),
        },
        null,
        2,
      ),
    );
    throw error;
  } finally {
    await writeFile(join(root, `${mode}-server.log`), log);
    await context.close();
    if (server.pid) {
      try {
        process.kill(-server.pid, "SIGTERM");
      } catch (error) {
        if (error.code !== "ESRCH") console.warn("Failed to stop test server:", error);
      }
    }
  }
}
try {
  await check("dev", 5293);
  await check("preview", 5294);
} finally {
  await browser.close();
}
await writeFile(join(root, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
console.log(JSON.stringify(evidence, null, 2));
