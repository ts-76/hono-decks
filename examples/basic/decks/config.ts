import { defineDecksConfig } from "hono-decks";

export default defineDecksConfig({
  mountPath: "/decks",
  build: { devReload: true, root: "decks", outDir: ".hono-decks", ogpCacheFile: "decks/ogp-cache.json" },
});
