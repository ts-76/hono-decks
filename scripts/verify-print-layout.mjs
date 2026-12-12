import assert from "node:assert/strict";

// A theme can position the entire design canvas, including its own overlay controls.
export async function verifyPrintLayout(browser, url) {
  const page = await browser.newPage();
  try {
    await page.goto(url);
    for (const positioned of [true, false]) {
      const style = positioned
        ? await page.addStyleTag({ content: ".hono-decks-slide-content { position: absolute; inset: 0; }" })
        : null;
      for (const [width, media] of [
        [1440, "screen"],
        [390, "screen"],
        [1440, "print"],
      ]) {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ media });
        const slides = await page.locator(".slide").evaluateAll((nodes) =>
          nodes.map((slide) => ({
            slot: slide.getBoundingClientRect().toJSON(),
            content: slide.querySelector(".hono-decks-slide-content").getBoundingClientRect().toJSON(),
          })),
        );
        assert.ok(slides.length >= 2);
        for (const [i, { slot, content }] of slides.entries()) {
          const context = `${width}px ${media}, positioned=${positioned}, slide ${i + 1}`;
          assert.ok(slot.width > 0 && slot.height > 0 && slot.left >= 0 && slot.right <= width, context);
          if (i) assert.ok(slot.top > slides[i - 1].slot.bottom, context);
          for (const edge of ["top", "left", "right", "bottom"]) {
            assert.ok(
              Math.abs(content[edge] - slot[edge]) < 1,
              `${context}: ${edge} expected ${slot[edge]}, got ${content[edge]}`,
            );
          }
        }
      }
      await style?.evaluate((node) => node.remove());
    }
  } finally {
    await page.close();
  }
}
