import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(new URL("../fixtures/hono-vite/package.json", import.meta.url))("playwright");
const origin = process.argv[2] ?? "http://127.0.0.1:52768";
const browser = await chromium.launch({ channel: "chromium" });
try {
  for (const [lang, width] of [
    ["en", 1280],
    ["ja", 375],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 850 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const ja = lang === "ja";
    await page.goto(new URL("/docs/preview?lang=" + lang, origin).href);
    const table = page.locator(".channel-matrix .hx-markdown-table");
    assert.ok(await table.evaluate((el) => el.scrollWidth <= el.clientWidth), "Both version columns should fit");
    const url = new URL("/docs/signals?lang=" + lang, origin);
    assert.equal((await page.goto(url.href)).status(), 200);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const deck = page.frameLocator('iframe[src*="signals.html"]');
    const slide = deck.locator('[data-slide-state="active"]');
    const button = (name) => slide.getByRole("button", { name, exact: true });
    const count = button(ja ? "カウント +1" : "Count +1");
    const play = button(ja ? "再生" : "Play");
    const pause = button(ja ? "停止" : "Pause");
    const back = button(ja ? "前へ" : "Back");
    const next = button(ja ? "次へ" : "Next");
    await count.click();
    await slide.locator("output").getByText("1", { exact: true }).waitFor();
    await next.click();
    await slide.getByText("2 / 3").waitFor();
    assert.equal(await slide.locator("output").textContent(), "0");
    assert.ok(Math.abs((await slide.locator("progress").evaluate((p) => p.value)) - 2 / 3) < 0.001);
    await back.click();
    await slide.getByText("1 / 3").waitFor();
    assert.equal(await slide.locator("output").textContent(), "1");
    await play.click();
    await pause.click();
    await play.click();
    await slide.getByText("2 / 3").waitFor();
    await back.click();
    await play.waitFor();

    await next.click();
    await next.click();
    await slide.getByText("3 / 3").waitFor();
    await button(ja ? "再生 ↺" : "Replay").click();
    await slide.getByText("1 / 3").waitFor();
    await pause.click();

    const form = page.frameLocator('iframe[src*="/try/void"]');
    const submit = form.locator("button");
    await submit.click();
    await form.getByText(ja ? "テーマを選んでください" : "Choose a topic first").waitFor();
    await form.locator("select").selectOption("code");
    const output = form.locator("output");
    await output.getByText(ja ? "コード" : "Code").waitFor();
    await form.getByRole("checkbox").uncheck();
    await output.waitFor({ state: "hidden" });
    await submit.click();
    await form.getByRole("heading", { name: ja ? "コード" : "Code" }).waitFor();
    await form.getByRole("link").click();
    await submit.waitFor();
    assert.deepEqual(errors, []);
    console.log(lang, width, "Signals, playback, validation and redirect passed");
    await page.close();
  }
} finally {
  await browser.close();
}
