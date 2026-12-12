import assert from "node:assert/strict";

// Decode the browser's actual pixels, including compositor rounding at the canvas edges.
async function sampleSlide(page) {
  const png = await page.screenshot();
  return page.evaluate(async (encoded) => {
    const bytes = Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const { width, height } = image;
    const ctx = new OffscreenCanvas(width, height).getContext("2d");
    ctx.drawImage(image, 0, 0);
    image.close();
    const red = (x, y) => ctx.getImageData(x, y, 1, 1).data[0];
    return [
      red(0, height / 2),
      red(width - 1, height / 2),
      red(width / 2, 0),
      red(width / 2, height - 1),
      red(width / 2, height / 2),
    ];
  }, png.toString("base64"));
}

export async function verifySlidePaint(browser, url) {
  for (const deviceScaleFactor of [1, 2]) {
    const page = await browser.newPage({ deviceScaleFactor, viewport: { width: 1441, height: 810 } });
    try {
      // An odd viewport width used to leave a white column on dark themes.
      for (const [reverse, transition] of [
        [false, null],
        [true, "fade"],
        [false, "fade-out"],
        [true, "fade-out"],
      ]) {
        await page.goto(url + (reverse ? "?slide=2" : ""));
        await page.addStyleTag({
          content: `
          :root { --hono-decks-transition-duration: 60s; --hono-decks-transition-easing: linear; }
          .slide { background: #101010; }
          .slide[data-slide-index="1"] { background: #303030; }
          .hono-decks-slide-content { visibility: hidden; }
        `,
        });
        assert.deepEqual(await sampleSlide(page), Array(5).fill(reverse ? 48 : 16));
        if (transition) {
          await page
            .locator(".slide")
            .nth(reverse ? 0 : 1)
            .evaluate((el, value) => el.setAttribute("data-transition", value), transition);
        }
        await page.keyboard.press(reverse ? "ArrowLeft" : "ArrowRight");
        await page.waitForFunction(() => document.getAnimations().some((a) => a.transitionProperty === "opacity"));
        await page.evaluate(() => {
          for (const animation of document.getAnimations()) {
            if (animation.transitionProperty !== "opacity") continue;
            animation.pause();
            animation.currentTime = animation.effect.getTiming().duration / 2;
          }
        });
        const midpoint = await sampleSlide(page);
        assert.ok(
          midpoint.every((value) => Math.abs(value - 32) <= 1),
          `Unexpected fade pixels at DPR ${deviceScaleFactor}: ${midpoint}`,
        );
      }
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(url);
      await page.keyboard.press("ArrowRight");
      assert.equal(await page.locator('.slide[data-slide-state="active"]').getAttribute("data-slide-index"), "1");
      assert.equal(await page.locator("[data-active-transition]").count(), 0);
    } finally {
      await page.close();
    }
  }
}
