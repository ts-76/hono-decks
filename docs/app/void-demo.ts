import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { html } from "hono/html";

// No persistence. Only a fixed topic ID can travel across the redirect.
export const voidDemo = new Hono()
  .get("/", (c) => {
    const ja = c.req.query("lang") === "ja";
    return c.html(
      html`<!doctype html>
        <html lang="${ja ? "ja" : "en"}">
          <head>
            <meta charset="utf-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            <meta name="robots" content="noindex" />
            <title>${ja ? "発表のテーマ" : "Talk topic"}</title>
            <style>
              :root {
                color-scheme: light dark;
                font:
                  16px/1.5 system-ui,
                  sans-serif;
              }
              body {
                margin: 0;
                padding: 1.25rem;
              }
              form,
              section {
                display: grid;
                gap: 1rem;
                max-width: 30rem;
                margin: auto;
              }
              select,
              button {
                font: inherit;
                border: 1px solid #888;
                border-radius: 0.5rem;
                padding: 0.55rem 0.8rem;
              }
              select {
                display: block;
                width: 100%;
                margin-top: 0.4rem;
              }
              button {
                background: #ff9054;
                color: #19151a;
                border: none;
                font-weight: 650;
                cursor: pointer;
              }
              output {
                font-weight: 650;
                margin-left: 0.7rem;
              }
              p {
                margin: 0;
                color: light-dark(#a12d00, #ffa780);
              }
            </style>
          </head>
          <body>
            <main id="app"></main>
            <script type="module" src="/static/preview/form.js"></script>
          </body>
        </html>`,
    );
  })
  .post("/", bodyLimit({ maxSize: 1024 }), async (c) => {
    const ja = c.req.query("lang") === "ja";
    const body: unknown = await c.req.json().catch(() => null);
    const topic = body && typeof body === "object" && "topic" in body ? body.topic : undefined;
    if (topic !== "code" && topic !== "design") {
      return c.json({ errors: { topic: ja ? "テーマを選んでください" : "Choose a topic first" } }, 422);
    }
    return c.redirect(`/try/void?lang=${ja ? "ja" : "en"}&topic=${topic}`, 303);
  });
