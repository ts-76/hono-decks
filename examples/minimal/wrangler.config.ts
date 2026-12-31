import { defineWranglerConfig } from "wrangler/experimental-config";

export default defineWranglerConfig({
  build: {
    command: "pnpm run decks:compile",
    watchDir: ["decks"],
  },
  types: {
    generate: false,
  },
});
