import { defineWranglerConfig } from "wrangler/experimental-config";

export default defineWranglerConfig({
  build: {
    command: "pnpm run decks:compile:hook",
    // The code deck shows a region of src/index.ts.
    watchDir: ["decks", "src"],
  },
  types: {
    generate: false,
  },
});
