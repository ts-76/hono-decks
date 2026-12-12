import assert from "node:assert/strict";

export async function verifyStyleCascade(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 500 }, reducedMotion: "reduce" });
  try {
    for (const path of ["", "/render", "/print", "/overview", "/presenter", "/embed"]) {
      const response = await page.request.get(url + path);
      assert.ok(response.ok(), path);
      const html = await response.text();
      assert.doesNotMatch(html, /<link\b[^>]*\brel=["']?stylesheet\b/i, path);
      const sheets = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)];
      assert.ok(sheets.length, path);
      for (const [, css] of sheets) assert.doesNotMatch(css, /!\s*important|@import\b/i, path);
    }
    await page.goto(url + "/embed");
    const frame = await page.locator(".hono-decks-frame-stage iframe").boundingBox();
    assert.ok(Math.abs(frame.height - 500) < 1 && Math.abs(frame.width - (500 * 16) / 9) < 1 && frame.y >= 0);
    const host = await page.evaluate(() => {
      const outside = document.createElement("aside");
      outside.className = "hono-decks-live";
      document.body.append(outside);
      document.querySelector("[data-hono-decks-viewer]").setAttribute("data-hono-decks-controls-hidden", "");
      const style = getComputedStyle(outside);
      return [style.opacity, style.pointerEvents];
    });
    assert.deepEqual(host, ["1", "auto"]);
    const controls = page.locator(".hono-decks-viewer-controls");
    assert.deepEqual(
      await controls.evaluate((el) => [getComputedStyle(el).opacity, getComputedStyle(el).transitionDuration]),
      ["0", "0s"],
    );

    await page.goto(url + "/overview");
    await page.addStyleTag({ content: "body{background:lime;color:red;font-size:22px}" });
    assert.deepEqual(
      await page.locator("body").evaluate((el) => {
        const style = getComputedStyle(el);
        return [style.backgroundColor, style.color, style.fontSize];
      }),
      ["rgb(0, 255, 0)", "rgb(255, 0, 0)", "22px"],
    );

    // Print the live presentation while the screen fit and a transition state are still set.
    await page.goto(url + "/render");
    const deck = page.locator(".hono-decks-deck");
    assert.notEqual(await deck.evaluate((el) => getComputedStyle(el).transform), "none");
    const slide = page.locator(".slide").first();
    await slide.evaluate((el) =>
      Object.assign(el.dataset, { activeTransition: "slide-left", slideDirection: "forward", slideState: "entering" }),
    );
    assert.equal(await slide.evaluate((el) => getComputedStyle(el).transitionDuration), "0s");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await slide.evaluate((el) => el.getAnimations().forEach((animation) => animation.finish()));
    assert.notEqual(await slide.evaluate((el) => getComputedStyle(el).transform), "none");
    await page.emulateMedia({ media: "print", reducedMotion: "no-preference" });
    assert.equal(await deck.evaluate((el) => getComputedStyle(el).transform), "none");
    assert.ok(
      await page.locator(".slide").evaluateAll(
        (slides) =>
          slides.length >= 2 &&
          slides.every((el) => {
            const style = getComputedStyle(el);
            return (
              style.display !== "none" &&
              style.visibility === "visible" &&
              style.transform === "none" &&
              style.opacity === "1"
            );
          }),
      ),
    );
  } finally {
    await page.close();
  }
}
