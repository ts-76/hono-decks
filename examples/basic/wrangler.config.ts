import { defineWranglerConfig } from "wrangler/experimental-config";

export default defineWranglerConfig({
  build: {
    command: "pnpm run decks:compile:hook",
    watchDir: ["decks"],
  },
  types: {
    generate: false,
  },
});
