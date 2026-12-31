# Static export

Use this route when decks must be served without a Worker, for example on GitHub Pages, or handed over as one HTML file. For PDF or PNG, use the browser export instead.

```bash
hono-decks export                       # every deck, to dist-decks/
hono-decks export launch --out public   # selected decks
hono-decks export --base /my-repo       # hosted under a path
hono-decks export launch --single       # one self-contained HTML file per deck
```

- Drafts and speaker notes are left out. `--presenter` adds presenter pages with the notes; never publish them unprotected.
- `--single` writes the presentation page only, without viewer controls. Navigate with the keyboard or by swiping.
- Options passed to the application's `createDecks()` do not apply. Put deck components in `components/index.tsx` and styles in `theme.css`.
- The command lists remote resources that still need a network connection.
- Existing files in the output directory are overwritten, not removed. Clear an old export yourself when decks were renamed.

## Verification

- Serve the directory with any static server under the same base path and open a deck, its islands, and its print page.
- Open a `--single` file directly from disk and move through the slides.
- Search the output for note text before publishing.
