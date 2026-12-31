# Build-time OGP example

This example creates one 1200×630 PNG per deck during the normal build. It does not launch a browser and does not add image-generation code to the Worker runtime.

## Why these dependencies are local

- `satori` turns a small JSX card into SVG.
- `@resvg/resvg-js` rasterizes that SVG to PNG.
- `hono-decks` itself has neither dependency. Projects that do not generate OGP images pay no install or build cost for them.

The bundled Atkinson Hyperlegible OTF files are loaded from `assets/fonts/`, so builds do not fetch remote assets. Satori accepts TTF, OTF, or WOFF fonts, but not WOFF2. Replace both font files and the two `fonts` entries in `scripts/ogp-card.tsx` when the card needs Japanese or another unsupported character set.

## Flow

1. `scripts/compile.ts` calls the public `compileDecks()` Node API and receives deck metadata and generated-module paths.
2. Title, description, author, and slug are read from each non-draft deck.
3. `createDeckPaths(mountPath, slug).ogImage` selects the output path, such as `public/decks/welcome/og.png`.
4. Satori and resvg create the PNG only when its bytes changed.
5. Wrangler Static Assets serves that file, while `viewer.openGraph: true` emits absolute Open Graph and Twitter Card metadata from the same path map.

`build.ogpCacheFile` is unrelated: it caches metadata fetched for `@[card](...)` link cards inside slides. This example generates the deck viewer's own share image.

## Run it

In a fresh checkout, run `pnpm install --frozen-lockfile` and `pnpm run build` at the repository root first. Then run these commands from `examples/ogp`.

```bash
pnpm run decks:compile
pnpm run dev
```

Open `/decks/welcome` and inspect `/decks/welcome/og.png`. `pnpm run check` also verifies the PNG signature and dimensions, type-checks the Worker and build script, and performs a Wrangler dry run.

Wrangler watches `decks`, `scripts`, and `assets/fonts`. The custom build regenerates both deck modules and OGP files.

## cf configuration

Use `cf dev`, `cf build`, and `cf deploy`. Use `cf deploy --mode production` only for the maintained public sample. `cloudflare.config.ts` owns the Worker, production account/domain, and bindings. `wrangler.config.ts` configures the bundler delegated to by cf, including the deck compilation watcher. The ignored `.hono-decks/` cache is recreated automatically; app-owned settings live in `decks/index.ts` and import `#decks`.

The cf examples enable `build.devReload`. In development, visible render and presentation pages check for a new build every 1.2 seconds and reload after a change. This resets island state. Vite keeps its own live update stream.
