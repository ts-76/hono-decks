# Authoring MDX

Use this route when writing or correcting `deck.mdx` or an adapter-backed `deck.md` file. Start with the basic syntax, then load the advanced sections only when the requested deck needs them.

## Basic deck structure

The first frontmatter block describes the deck. Each following `---` boundary starts a slide; a slide may immediately include its own frontmatter. Use `***`, `___`, or `<hr />` for a horizontal rule inside a slide. `---` inside fenced code stays code.

```mdx
---
title: Product update
description: What changed and why it matters
author: Product team
date: 2026-07-17
tags: [product, engineering]
theme: default
transition: fade
transitionDuration: 300ms
transitionEasing: ease-out
draft: false
presenter: true
---

---
title: Opening
layout: cover
class: opening-slide
background: "#0b1020"
---

# Product update

One clear sentence that frames the talk.

{/* Introduce the customer problem before the feature. */}

---
title: Outcomes
layout: default
transition: slide-left
---

## Outcomes

- Faster setup
- Fewer production surprises
- Clearer ownership
```

Deck frontmatter supports `title`, `description`, `author`, `date`, `tags`, `theme`, `transition`, `transitionDuration`, `transitionEasing`, `assets`, `draft`, `presenter`, and `duration`.

Set `duration: 20m` for a presenter timer target; `1h30m`, `90s`, and numeric minutes are supported. Runtime `presenter.duration` overrides it using seconds for numbers or the same strings. Press `T` to start or pause.

Slide frontmatter supports `title`, `layout`, `class`, `notes`, `background`, `transition`, `transitionDuration`, and `transitionEasing`. Unknown keys are preserved in `meta` and produce a compile warning.

Supported transitions are `none`, `fade`, `fade-out`, `slide-left`, `slide-right`, `slide-up`, `slide-down`, and `view-transition`.

## Markdown and MDX basics

Use headings, paragraphs, emphasis, links, images, blockquotes, ordered and unordered lists, task lists, tables, inline code, and fenced code. GFM is enabled.

~~~mdx
## Release checklist

- [x] Compile the deck
- [ ] Verify the print route

| Surface | Path |
| --- | --- |
| Viewer | `/decks/product` |
| Presenter | `/decks/product/presenter` |

```ts
app.route(decks.mountPath, decks.router())
```

![Architecture](./assets/architecture.svg)
~~~

Local image paths are rewritten during compilation. Put deck-local files under `assets/` and use relative paths.

In `.mdx`, exports, expressions, and JSX are supported:

```mdx
export const release = "2026.07"
export const metrics = ["42% faster", "3 fewer steps"]

## Release {release}

{metrics.map((metric) => <Badge label={metric} />)}
```

## Code blocks and diagrams

Options after the fence language work in `.mdx` decks:

~~~mdx
```ts {1|3-5|all} title="server.ts"
…
```

```ts file="/src/server.ts#routes" {2}
```

```mermaid title="Publishing"
flowchart LR
  A[Write] --> B[Compile]
```
~~~

- `{2-3,7}` tones down the other lines. `|` separates steps that advance together with fires in source order; `all` restores the whole block.
- `title` shows a caption.
- `file` loads existing code, so leave the block empty. `./` is relative to the deck, `/` is the project root. `#name` selects a `// #region name` … `// #endregion` block and `#L10-L20` selects lines. Line numbers in `{…}` count from the first line shown. Prefer a region over copying code that exists in the project.
- `mermaid` blocks become SVG at build time. Keep labels short enough for the slide, and use `<CodeBlock lang="mermaid">` to show the source.

`hono-decks check` reports options without an effect, missing lines, files, or regions, and diagram syntax errors.

## Markdown adapter and islands

`.md` decks require a configured Markdown adapter. Void init configures it; Hono and HonoX default to MDX. For Hono Markdown, a `<script>` may contain relative default TSX/JSX imports marked `with { island: "load" }` (also `visible`, `idle`, or `media:(query)`). Imported island tags accept literal string and boolean props, not JSX expressions or children; arbitrary script code is unsupported. Do not substitute MDX component-registry or expression syntax into `.md`. See the package README for setup and examples.

## Speaker notes

Use the slide `notes` frontmatter field or MDX comments. Comments are removed from visible slide output and collected as presenter notes.

```mdx
---
notes: |
  Pause after the headline.
  Explain the build/runtime boundary.
---

## Compile once, serve everywhere

{/* Open the presenter route before the live demo. */}
```

## Built-in components

- `<Hero>`: `title`, `subtitle` or `description`, `eyebrow`, `image` or `src`, and `featured`
- `<CodeBlock>`: `lang`, `filename` or `title`, and `highlight` (`2`, `2-3,7`, or steps such as `2-3|5|all`)
- `<EmbedFrame>`: iframe with sandbox, fallback, and print behavior
- `<SocialEmbed>`, `<TweetEmbed>`, and `<LinkCard>`: social and link surfaces
- `<Fire>`: explicit reveal wrapper; prefer the Markdown directive for ordinary prose

```mdx
<Hero
  eyebrow="Architecture"
  title="Build-time MDX"
  subtitle="Generated modules run on the Worker"
  image="./assets/pipeline.svg"
/>

<CodeBlock lang="ts" filename="src/index.ts" highlight="4">
import { Hono } from "hono";
import { decks } from "./decks";

const app = new Hono();
app.route(decks.mountPath, decks.router());
</CodeBlock>
```

## Fire reveals

Markdown content uses a container directive:

```mdx
:::fire{effect="fade-up"}
This appears on the next reveal step.
:::
```

Lists can reveal items in source order:

```mdx
:::fire{each="item" depth="2" every="1"}
- First point
  - Nested detail
- Second point
:::
```

Block-level custom components may use `fire` and `at`:

```mdx
<MetricCard fire="scale" at="+1" label="Activation" value="42%" />
```

`at` accepts a non-negative integer or a relative value such as `+1`. Do not use `$fire`, `order`, `v-click`, or `fire` on HTML elements or inline custom components.

## Embeds and link cards

```mdx
@[youtube](https://www.youtube.com/watch?v=dQw4w9WgXcQ)

@[x](https://x.com/honojs/status/1659577874821836801)

@[card](https://hono.dev/)

@[embed](https://example.com/embed/status)
```

`@[card]` metadata is resolved at compile time when available. `build.ogpCacheFile` stores that external metadata cache; it is not the deck's social share image.

## Deck-local components

Use this structure:

```text
decks/product/
  deck.mdx
  theme.css
  assets/
    diagram.svg
  components/
    index.tsx
    client/
      index.tsx
```

`components/index.tsx` contains server-rendered Hono JSX components. An island needs two exports with the same name: an object with `client: true` in `components/index.tsx`, and the browser implementation in `components/client/index.tsx`.

```tsx
// components/index.tsx
import type { SlideComponentProps } from "hono-decks";

export const Counter = {
  client: true,
  component: (props: SlideComponentProps) => <button type="button">{Number(props.initial ?? 0)}</button>,
};

// components/client/index.tsx
import { useState } from "hono/jsx/dom";

export function Counter({ initial = 0 }: { initial?: number }) {
  const [count, setCount] = useState(initial);
  return <button type="button" onClick={() => setCount(count + 1)}>{count}</button>;
}
```

A plain function in `components/index.tsx` renders but never hydrates. A client export without a server export fails to render.

Client props may contain only strings, finite numbers, booleans, `null`, arrays, and plain objects composed from those values. Keep callbacks and interactive state in the client component.

## Authoring quality check

- Use a short title and one primary idea per slide.
- Keep visible body copy sparse enough for a 32px base size.
- Split long lists, large tables, and multi-screen code into multiple slides.
- Add useful alt text to images and titles to embeds.
- Confirm the application build or development compiler succeeds after syntax changes and resolve warnings.

## Built-in layouts

Set `layout` in slide frontmatter to `two-cols`, `image-left`, `image-right`, `section`, `quote`, or `center`, in addition to `default`, `cover`, and `statement`. In an MDX `two-cols` slide, put `::right::` on its own line with blank lines around it. Content before and after it forms the two columns.

~~~mdx
---
layout: two-cols
---
## Left

First column

::right::

## Right

Second column
~~~

For image layouts, set `image: ./assets/photo.jpg` or a remote URL and optionally `image-alt: Description`. An omitted alt makes the image decorative. Use a heading and subtitle for `section`, or a Markdown blockquote followed by attribution for `quote`. `center` centers content horizontally and vertically; `statement` only centers vertically. Adjust `--hono-decks-column-gap`, `--hono-decks-image-width`, and `--hono-decks-image-radius` in a theme. The column marker is supported in MDX decks.
