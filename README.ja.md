# hono-decks

<p align="center">
  <img src="assets/icon-512.png" alt="Honoの炎と重なったプレゼンテーションスライドを組み合わせたHono Decksアイコン" width="160" />
</p>

[English](https://github.com/ts-76/hono-decks/blob/main/README.md) | 日本語 · 先行版 [EN](https://github.com/ts-76/hono-decks/blob/next/README.md) / [JA](https://github.com/ts-76/hono-decks/blob/next/README.ja.md)

**安定版**（Hono 4・5） · [導入と対応バージョン](https://hono-decks.com/docs/preview?lang=ja) · [Signals と `useDeck()` の先行版デモ](https://hono-decks.com/docs/signals?lang=ja) · [コードの段階表示・ファイル読み込み・Mermaid](https://hono-decks.com/docs/authoring?lang=ja#code)

Hono / Cloudflare Workers で MDX の slide deck を配信するための monorepo です。MDX は CLI で TypeScript module に変換され、Worker は生成済み module だけを読み込みます。

CLIのinitは `decks/index.ts` を作り、package.jsonに `#decks` を登録します。中間コードはGit管理しない内部キャッシュ `.hono-decks/` に保存し、既存のdev/build/typecheck/test/deployコマンドの前にコンパイルを追加します。Viteは引き続きメモリ上の仮想モジュールを使います。独自ビルド向けの `build.outDir` 指定も維持しています。Basic・Minimal・OGPは `cf dev/build/deploy` を使い、`wrangler.config.ts` はcfが使うビルド処理の設定だけを保持します。

cf のサンプルでは `build.devReload` を有効にしています。開発中は表示中のスライドと投影画面が1.2秒ごとにビルドの更新を確認し、変更があれば再読み込みします。Island の状態はリセットされます。Vite では従来のライブ更新を使います。

ワークスペースではルートの `overrides` で開発中の hono-decks を使います。Basic、Minimal、HonoX、OGP を単独でインストールする場合は、Hono 5 に対応した hono-decks 2.3.0 以降の 2.x が必要です。

## 最短の導入

```bash
pnpm add hono hono-decks
pnpm exec hono-decks init
pnpm exec hono-decks compile
```

`init` は次の 3 ファイルを作り、`.gitignore` に `/.hono-decks/` を追加します。

```ts
// decks/config.ts — CLI と Vite plugin だけが読むビルド設定
import { defineDecksConfig } from "hono-decks";

export default defineDecksConfig({
  mountPath: "/decks",
  build: {
    root: "decks",
    outDir: ".hono-decks",
  },
});
```

```ts
// decks/index.ts — ランタイムのオプションはここに書く
import { createDecks } from "#decks";

export const decks = createDecks();
```

```mdx
---
title: Welcome
---

# Welcome
```

アプリに router を mount すると `/decks/welcome` で表示できます。

```ts
// src/index.ts
import { Hono } from "hono";
import { decks } from "../decks";

const app = new Hono();
app.get("/", (c) => c.redirect(decks.paths("welcome").viewer));
app.route(decks.mountPath, decks.router());
export default app;
```

1.x から移行する場合は [MIGRATION.md](MIGRATION.md#日本語) を参照してください。

## API の考え方

`hono-decks.config.ts` はビルド専用です。CLI と Vite plugin だけが読み、Worker は import しません。compiler は `mountPath` を asset URL と生成モジュールに埋め込むため、`decks.mountPath` は常にコンパイル時の値です。別のパスに mount すると、壊れたリンクを返す代わりに明示的なエラーになります。

生成された `createDecks(options)` は、アプリで必要な操作をまとめた API を返します。

```ts
decks.mountPath;
decks.source;
decks.router();
decks.context();
decks.paths("welcome");
```

`decks.paths(slug)` は次を返します。

```ts
{
  viewer,
  render,
  print,
  overview,
  presentation,
  presenter,
  embed,
  exportPdf,
  exportPng,
  ogImage,
  assets,
}
```

custom viewer や route では文字列を連結せず、この path map または `DeckPageMeta.paths` を使います。

```ts
createDecks({
  viewer: {
    controls: {
      after: ({ meta }) => [
        { type: "link", href: `${meta.paths.viewer}/about`, label: "Details" },
      ],
    },
  },
});
```

## Dev integration

通常の `dev` コマンドへ生成処理を統合します。Cloudflare WorkersではWranglerのcustom buildを使います。

```jsonc
// wrangler.jsonc
{
  "build": {
    "command": "hono-decks compile",
    "watch_dir": ["decks"]
  }
}
```

これでdeck変更時に自動compileされます。ブラウザも自動更新するため、dev scriptでは`wrangler dev --live-reload`を使います。生成ファイルは dev・build・typecheck のたびに作り直されるため、`.hono-decks/` はGitで管理しません。

HonoXやViteを使う場合は `hono-decks init --framework hono`(または `honox`、`void`)を実行するか、pluginを追加します。pluginは生成モジュールをメモリ上に保持して `virtual:hono-decks` として公開し、ディスクには書き出しません。

```ts
// vite.config.ts
import { honoDecks } from "hono-decks/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [honoDecks()],
});
```

```ts
// src/decks.ts
/// <reference types="hono-decks/vite-env" />
import { createDecks } from "virtual:hono-decks";

export const decks = createDecks();
```

Viteでは、対応する編集なら表示位置とIslandの状態を保って更新します。クライアントコードの変更時などは表示用iframeを再読み込みし、Islandの状態を初期化します。どちらも利用者が実行するコマンドは既存の `pnpm run dev` だけです。`hono-decks compile --watch` は独自ツールへ組み込む場合の低レベルな選択肢として残しています。

config を別名にした場合だけ `hono-decks compile --config path/to/config.ts` を使います。

## Runtime config

ランタイムのオプションは `createDecks()` に渡します。resolver はすべて object argument を1個受け取り、型パラメーターで Worker の binding を `c.env` に反映できます。

```ts
// src/decks.ts
import type { DeckBrowserRunBinding } from "hono-decks";
import { createDecks } from "#decks";

interface AppEnv {
  Bindings: {
    BROWSER?: DeckBrowserRunBinding;
    DECK_EXPORT_TOKEN?: string;
  };
}

export const decks = createDecks<AppEnv>({
  presenter: {
    enabled: ({ dev }) => dev,
    viewerControl: true,
  },
  export: {
    authorize: ({ c }) =>
      c.req.header("authorization") === `Bearer ${c.env.DECK_EXPORT_TOKEN}`,
    browser: ({ c }) => c.env.BROWSER,
    pdf: true,
    png: true,
  },
});
```

`dev`を省略すると、ViteとWranglerが設定する`NODE_ENV`から判定します。標準設定では、`vite`と`wrangler dev`は開発モード、プロダクションビルドと`wrangler deploy`は本番モードになります。`dev: false`やresolverを指定した場合は明示値が優先され、判定できない環境では本番モードとして扱われます。

`decks.router(overrides)` のマージ規則は一つです。オブジェクトは再帰的にマージ、配列は連結し、それ以外の値(`false` や関数を含む)は置き換えます。機能を明示的に止める場合は `export: false`、`embed: false`、`presenter: false` を指定できます。

デッキが無い場合・本番での下書き・無効にしたページは、アプリの `notFound` ハンドラーに任せます。404 ページは `app.notFound()` で決められます。

`source` で生成済みの source を拡張できます。たとえば asset を R2 から配信する場合です。

```ts
import { withR2Assets } from "hono-decks";

export const decks = createDecks<AppEnv>({
  source: (source) => withR2Assets(source, { bucket: (c) => c.env.DECK_ASSETS }),
});
```

## Custom route

```ts
import type { DeckContextVariables } from "hono-decks";
import { decks } from "./decks";

const app = new Hono<{ Variables: DeckContextVariables }>();

app.get(
  `${decks.mountPath}/:slug/about`,
  decks.context(),
  (c) => c.html(renderDetails({
    deck: c.var.deck,
    meta: c.var.deckMeta,
    toc: c.var.deckToc,
  })),
);
```

configured middleware は source、mount path、draft/dev policy を標準 router と共有します。

## Directory deck

```text
decks/product/
  deck.mdx
  theme.css
  assets/
    architecture.svg
  components/
    index.tsx
    client/
      index.tsx
```

- `theme.css`: deck 固有 style
- `assets/`: compile 時に public path へ書き換える local asset
- `components/index.tsx`: server component
- `components/client/index.tsx`: browser で hydrate する island component

island には、両方のファイルで同じ名前のエクスポートが必要です。`components/index.tsx` では、`client: true` とサーバー側で描画する `component` を持つオブジェクトをエクスポートします。

```tsx
// components/index.tsx
import type { SlideComponentProps } from "hono-decks";

export const Counter = {
  client: true,
  component: (props: SlideComponentProps) => <button type="button">{Number(props.initial ?? 0)}</button>,
};
```

## 既定スタイルを拡張する

hono-decks の既定の見た目は、2つのカスケードレイヤーにまとめています。`@layer hono-decks.base` はトークン・ページの既定値・スライド内の文字組み、`@layer hono-decks.components` は組み込みコンポーネントとビューアー・発表者画面・オーバービューの見た目です。レイヤー内のセレクターはすべて `:where()` で包んでいるため、詳細度は0です。`theme.css`、デッキのコンポーネントが出力する CSS、ルーターの `style` オプション、`viewer.style`、埋め込み先ページの CSS など、レイヤー外のルールであれば、`!important` やセレクターの追加なしに既定値を上書きできます。

```css
/* decks/product/theme.css: 単純なセレクターで十分です */
code {
  border-radius: 999px;
}
```

ビューアーはスライドの進捗を、スライド下端の高さ4pxのバーで表示します。現在の位置は `role="progressbar"` の値と、画面には表示しないテキストで支援技術に伝えます。`viewer.controls.progress` に `"count"` を指定すると「n / total」の数字表示、`"both"` でバーと数字の両方になります(既定は `"bar"`)。バーの色は `--hono-decks-viewer-progress-color` と `--hono-decks-viewer-progress-track` で変えられ、`viewer.controls.hidden: ["position"]` で進捗表示を非表示にできます。

スライドの重ね合わせ・切り替え・段階表示・キャンバスの拡大縮小・印刷レイアウトなど、動作に必要なルールはレイヤーに入れず、従来の詳細度のまま出力します。そのため、テーマに `.slide { position: relative; }` のような指定があっても表示の仕組みは壊れません。これらは `--hono-decks-transition-duration`、`--hono-decks-transition-easing`、`[data-fire-effect]` の `--fire-*` などのカスタムプロパティで調整します。

アプリ側の CSS もレイヤーを使っている場合(Tailwind CSS v4 など)は、hono-decks のスタイルより前にレイヤーの順序を宣言し、アプリのレイヤーを後ろに置いてください。

```css
@layer hono-decks, theme, base, components, utilities;
```

## Embed / export / print

外部 iframe は `embed` オプションで明示的に有効化し、`frameAncestors` に埋め込み元 origin を列挙します。

```ts
createDecks({
  embed: {
    frameAncestors: ["https://blog.example.com"],
    robots: false,
  },
});
```

PDF/PNG は Cloudflare Browser Rendering binding を `browser: ({ c }) => c.env.BROWSER` で返します。export control は `authorize` が通った request にだけ表示されます。

Viewer 上の `Cmd + P` / `Ctrl + P` は print route へ移動し、すべての slide を印刷対象にします。

## スライドのオーバービュー

`/:slug/overview` は、デッキのテーマのまま全スライドをサムネイルのグリッドで表示します。サムネイルを選ぶとそのスライドからビューアーで開き、ビューアーのグリッドボタンからは現在のスライドを強調した状態でオーバービューを開けます。`pages: { overview: false }` で無効化でき、ボタンだけを隠す場合は `viewer.controls.hidden: ["overview"]` を指定します。

## Build-time OGP images

`viewer.openGraph` を有効にすると、viewer は `decks.paths(slug).ogImage` を使って Open Graph / Twitter Card の絶対URLを出力します。画像生成ライブラリは core へ含めていません。

```ts
createDecks({
  viewer: { openGraph: true },
});
```

`examples/ogp` は Satori と resvg を example だけの依存として追加し、frontmatter から 1200×630 PNG をビルド時に生成して Workers Static Assets で配信するレシピです。Browser Rendering binding は不要です。`build.ogpCacheFile` はスライド内 LinkCard 用の外部メタデータキャッシュであり、この share image 生成とは別機能です。

### X(Twitter)の Player Card

`twitterPlayer` を指定すると、ポスト内でスライドを再生できる Player Card を出力します。カードはデッキの `embed` ルートを参照するため、`embed` も有効にしてください。hono-decks はそのルートの `frame-ancestors` に X のオリジンを自動で追加します。配信は HTTPS が必須です。

```ts
createDecks({
  embed: {},
  viewer: { openGraph: { twitterPlayer: true } }, // または { width: 1280, height: 720 }
});
```

X は Player Card の公式ドキュメントを公開しておらず、挙動が変わる可能性があります。[2026年10月の公開検証](https://thehouse.game/updates/2026-10-22-interactive-x-embeds)では、通常のポストは承認の手続きなしに Web 版でインライン表示されました。一方、X のモバイルアプリでは埋め込み URL がアプリ内ブラウザで開き、X の記事(Articles)ではプレーヤーが動きませんでした。画像だけを表示する環境もあるため、`ogImage` も用意しておいてください。X はカードを URL 単位でキャッシュします。タグを変えた後は、クエリ文字列を付けるなど別の URL で共有すると反映を確認できます。

## Public entries

- `hono-decks`: `defineDecksConfig`、ランタイムのオプションの型、customization、deck authoring
- `hono-decks/advanced`: raw router/source/renderer を組み立てる Worker-safe な低レベル API
- `hono-decks/client`: client island hydration
- `hono-decks/node`: Node 専用の compiler、config loader、local filesystem adapter
- `hono-decks/vite`: 開発中にデッキをcompile・監視する Vite integration
- `hono-decks/honox`: HonoX のルート連携(`virtual:hono-decks/honox` が使用)
- `hono-decks/cli`: programmatic CLI

通常は root entry と生成された `createDecks()` を使ってください。

```ts
import { decksRouter, manifestDeckSource } from "hono-decks/advanced";

const source = manifestDeckSource(manifest);
app.route("/internal", decksRouter({ source }));
```

advanced entry は独自 source や独自 pipeline を作る場合に限定します。

## Examples

- `examples/minimal`: standalone Worker の最小構成
- [examples/basic](examples/basic/README.md#try-the-custom-decksource-with-r2): R2 assets、Browser Rendering、custom page、client components
- `examples/honox`: `virtual:hono-decks/honox` で HonoX の file route に router を追加
- `docs`: ドキュメントサイトと埋め込みデモ
- `examples/ogp`: Satori による browserless な build-time OGP 生成
- [examples/void](examples/void) は npm 公開版の hono-decks 2.5.0 と Hono 4 を使います。PR の CI では公開予定のパッケージと Hono 5 の組み合わせも検証します。

初回はリポジトリのルートで `vp install --frozen-lockfile`、`vp run build` の順に実行してください。Basic、Minimal、OGP は `decks/config.ts` にビルド設定を、`decks/index.ts` に実行時の設定を置きます。ルートで `vp run generate` を実行すると、3つのサンプルをまとめてコンパイルできます。

## 開発への参加

```bash
vp install
pnpm --dir packages/decks run test   # src に対する単体テスト(ビルド不要)
vp run verify                       # 全体の検証(build、generate、lint＋format、typecheck、test)
```

各ワークスペースの typecheck と test は並列で実行します。公開ビルドを検査する `*.dist.test.ts` は `pnpm --dir packages/decks run test:dist` で実行します。

## Cloudflare

copy 可能な Worker example は JSONC の Wrangler config、current compatibility date、`nodejs_compat`、`wrangler types` で生成した binding type を基準にします。secret は config の `vars` へ置かず `wrangler secret put` で登録してください。

ドキュメントの編集方法、コンポーネントの配置、サイト設定は[ドキュメントサイトのガイド](docs/README.md)を参照してください。

## Maintainer release flow

`main`に入ったConventional Commitsをもとに、GitHub Actionsが`hono-decks`をnpmへ公開します。semantic-releaseは最新のリリースタグと、それ以降のコミットから次のバージョンを決めます。`feat`はマイナー、`fix`と`perf`はパッチ、破壊的変更はメジャーリリースになります。`fix(ci)`はリリースの対象外です。PRでは`vp run verify`を実行し、`main`のRelease workflowでは同じ確認と`vp run smoke:package:compat`を通した後に公開します。

破壊的変更を公開するときは、最終コミットのメッセージに`feat!:`（scope付きは`feat(scope)!:`）または`BREAKING CHANGE:` footerを残してください。squash mergeではPR本文だけでなく、最終的なコミットメッセージにこの指定があることを確認します。

リポジトリ内の`packages/decks/package.json`には、過去の公開バージョンが残る場合があります。semantic-releaseは公開用の作業環境でこの値を更新します。`scripts/verify-release-baseline.mjs`は、ソースに記載されたバージョンと同じタグが履歴にあることを確認します。タグがない場合、Release workflowは検証だけを行い、公開をスキップします。現在の公開版は[npm](https://www.npmjs.com/package/hono-decks)または[GitHub Releases](https://github.com/ts-76/hono-decks/releases)で確認してください。Release workflowでは、Hono 4 と Vite 6・7・8 の組み合わせ、および Hono 5.0.2 と Vite 8 の組み合わせを`vp run smoke:package:compat`で検証します。

PR の CI では次のブラウザーと PDF の検証を実行します。手元でも同じコマンドを使えます。両コマンドには`agent-browser`のChromium binaryが必要で、PDF previewの検証にはPopplerまたはmacOS Quick Lookも必要です。準備方法は[basic exampleのlocal smoke checks](examples/basic/README.md#local-smoke-checks)を参照してください。

```bash
vp run smoke:viewport
vp run smoke:pdf
```

ローカルの`smoke:pdf`は開発者環境のbrowserで`/print` surfaceをPDF化するチェックであり、`/export.pdf`やCloudflare Browser Runは呼びません。本番のexport routeは`BROWSER` bindingを使います。deploy済みまたはremote bindingのWorker経路を検証する場合は、originとexport tokenを設定してcredentialed smokeを実行してください。

```bash
export HONO_DECKS_BROWSER_RUN_ORIGIN=https://your-worker.example.com
export HONO_DECKS_BROWSER_RUN_TOKEN=your-export-token
vp run smoke:browser-run
```

このcredentialed checkにはdeploy済みまたはremote bindingのWorkerが必要なため、その環境を設定するまではgeneric CIやrelease validationには含めません。

credentialed validationを繰り返し実行する場合は、protectedな`browser-run-smoke` environmentに`HONO_DECKS_BROWSER_RUN_ORIGIN` variableと`HONO_DECKS_BROWSER_RUN_TOKEN` secretを設定し、`main`だけを対象にして`Browser Run smoke` workflowを手動起動してください。このworkflowは実際の`/export.pdf` routeを呼び、返却されたPDFをartifactとして保存します。local browserのinstallや実行は行いません。

次のコマンドブロックはmerge後にGitHub Actionsが実行する確認とrelease commandを示したものです。release commandはmerge前のbrowser/PDF手動gateには含めません。

```bash
vp install --frozen-lockfile
vp run verify
vp run smoke:package:compat
node node_modules/semantic-release/bin/semantic-release.js
```

新しい基準を作る場合は、`packages/decks/package.json` のversionを先に公開し、同じcommitへ対応するannotated tagを付けます。`npm publish` には npm account のloginと2FAが必要です。npmの `hono-decks` package settingsでは、GitHub ActionsのTrusted Publisherを次の内容で登録します。

- Organization or user: `ts-76`
- Repository: `hono-decks`
- Workflow filename: `release.yml`

以後は npm token を GitHub Secrets に置かず、GitHub OIDC と provenance で公開します。package version、npmの公開version、対応するGit tagは同じ基準に揃えてください。

## Markdownアダプター

従来の `build.markdown: "void"` に加えて、ビルド時に読み込むアダプターを指定できます。

```ts
export default defineDecksConfig({
  mountPath: "/decks",
  build: {
    root: "decks",
    markdown: { adapter: "hono-decks/adapters/hono-markdown" },
  },
});
```

Void 1.21.1 の Markdown 自動導入では、安定版 2.6.0 は Hono `^4.13.26` を前提とします。Hono 5 では[先行版の手順](https://hono-decks.com/docs/preview?lang=ja#void)を確認してください。

このブリッジは共通の `@ts-76/hono-markdown` を利用します。共通パッケージはVoid・Viteに依存しません。

新しい導入では `@ts-76/hono-markdown` 0.2.1以降がパーサー2パッケージを自動導入します。利用者側で `markdown-exit`・`markdown-it-container` を追加する必要はありません。既存Void 1.1用の0.6アダプターでは従来のpeer依存をinitが補完します。

このアダプターを選ぶ場合はコンパイラー用peer dependenciesも導入します。
既存の `markdown: "void"` は、既に導入したVoidアダプターの公開コンパイラーAPIでも引き続き動作します。
`init --framework void --install` の導入手順、既存のdev／buildコマンドは変わりません。

アダプターはビルド時にだけ読み込まれます。設定ファイル自体もWorkerのバンドルには含まれません。
Hono＋Vite・HonoXは引き続きMDXが標準で、VoidやMarkdown用パーサーの追加は不要です。
これらでMarkdownを使う場合は、共通パッケージとコンパイラー用peer dependenciesを導入し、上記ブリッジを選択します。
Viteは仮想モジュールを利用し、既存の `hono-decks compile` はファイル出力を維持します。

独自アダプターは `createMarkdownAdapter({ cwd, options })` をexportし、`read(source)`、非同期の
`compile(source, { sourcePath })`、`client(islands)` を返します。型は `hono-decks/adapters/hono-markdown` からimportできます。
スライド分割・メタデータ・アセット・ルーティング・表示中スライドの判定はhono-decksが担当し、Markdownの変換とislandのスケジュールはアダプターが担当します。
同じVoidアプリにhonoxpressを組み込んでも、ドキュメントとスライドが互いの内部実装に依存する必要はありません。

生成されたクライアントのバンドルは、mount path配下の拡張子なしの`/_assets/client`で配信します。
`@hono/vite-dev-server`が標準で`.js`を除外するためです。配信は既存アプリのミドルウェア・認可を通り、
`createDecks({ client: { path } })`で変更できます。VoidなしのMarkdown実アプリ検証は、
`HONO_MARKDOWN_PACKAGE`に共通パッケージのtarballを指定し、`node scripts/verify-vite-init.mjs`で実行できます。

プレゼンテーションは次の1枚の画像・CSS背景画像を先読みし、デコード済みのリソースを同じ画面内で再利用します。背景画像の保持数には上限を設け、データ節約モードでは自動先読みを控えます。埋め込みローカルアセットの既定値はETagによる再検証（`public, max-age=0, must-revalidate`）です。明示的なキャッシュ設定は維持し、開発時のアセット応答は `no-store` にします。

## プレゼンタータイマー

デッキのフロントマターに `duration: 20m` を指定すると、発表時間の目安を表示します。`1h30m`、`90s`、分単位の数値も使えます。`createDecks({ presenter: { duration: 1200 } })` で上書きできます。こちらの数値は秒単位で、同じ文字列形式も使えます。タイマーは自動では開始しません。発表を始めるときに開始ボタンか `T` キーで開始し、`T` キーで一時停止し、Reset でリセットします。タイマー下の「設定」を開いて目標時間(分)を入力すると、その発表者タブでの目標時間を設定・変更できます。設定値より優先され、再読み込み後も保持され、リモート操作の画面にも反映されます。空にすると目標時間を外します。「既定に戻す」で設定値に戻せます。経過時間と一時停止状態はプレゼンターのタブを再読み込みしても保持されます。目標時間がある場合は、残り時間とペースも表示します。ペースは、現在のスライドに割り当てた時間と比べて、予定どおり・先行・遅れのどれかを示します。スライドのフロントマターに `time: 3m`(`duration` と同じ書式)を書くと、そのスライドの持ち時間を指定できます。指定のないスライドは残りの時間を等分します。付録の最初のスライドに `appendix: true` を書くと、そのスライドと以降のスライドをペースの計算から外します。表示する項目は、デッキのフロントマターの `timer: { pace: false, remaining: false, overtime: false }` か、`createDecks()` の `presenter: { timer: { ... } }` で既定値を決められます。発表者画面ではタイマー下の「設定」の「表示」からタブ単位で切り替えられ、リモート操作の画面にも反映されます。残り時間を非表示にしても、超過時間を表示する設定なら発表時間を超えた時点で超過時間を表示します。超過時間を非表示にすると、残り時間は 00:00 で止まります。

## デッキの検査

`hono-decks check` は、すべてのデッキをメモリ上でコンパイルし、問題点を直し方のヒント付きで一覧表示します。ファイルは書き出しません。フロントマターの打ち間違い、見つからない画像や公開対象外の画像、未定義のコンポーネント、クリックに反応しない island を検出します。

~~~text
decks/launch/deck.mdx
  slide 2  warning  Unknown slide frontmatter key "layuot" is preserved in meta. [unknown-frontmatter-key]
    Hint: Did you mean "layout"?

Checked 1 deck: 0 errors, 1 warning.
~~~

コンパイルできないデッキがあると終了コードは 1 です。`--strict` を付けると警告でも 1 になります。`--json` はスクリプトやコーディングエージェント向けに `ok`、`decks`、`diagnostics` を出力します。コンポーネントの実行やレイアウトの計測は行いません。`createDecks({ components })` で渡したコンポーネントは未定義として報告します。

## 静的ファイルへの書き出し

`hono-decks export` は、Worker を動かさないホスト向けにデッキを静的ファイルとして書き出します。

~~~bash
hono-decks export                       # すべてのデッキを dist-decks/ へ
hono-decks export launch --out public   # 1つのデッキだけ
hono-decks export --base /my-repo       # GitHub Pages など、パスの下で公開する場合
hono-decks export launch --single       # サーバーなしで開ける1つの HTML ファイル
~~~

書き出すのは、デッキ一覧、ビューアー、スライド本体、発表画面、印刷画面、オーバービューと、ローカルのアセット、island です。下書きと発表者ノートは含めません。`--presenter` を付けると発表者画面も書き出しますが、ノートを含むため、保護せずに公開しないでください。

`--single` は、ローカルのアセットと island を発表画面に埋め込みます。外部の画像、動画、埋め込みの表示にはネットワーク接続が必要で、該当する URL はコマンドの実行時に表示します。アプリが `createDecks()` に渡す `components` や `style` などのオプションは、書き出しには反映されません。出力先の既存ファイルは上書きしますが、削除はしません。

## 開発中のはみ出し警告

開発時は表示中のスライドを検査し、1920 × 1080 のキャンバスからはみ出す要素や、`overflow: hidden` / `clip` で切れる内容を警告パネルと枠線で示します。スライドの切り替え、画面サイズ変更、画像・フォントの読み込み、ライブ更新後に再検査します。意図的にはみ出す要素に `data-hono-decks-allow-overflow` を付けると、その子要素も検査対象外になります。装飾用の `aria-hidden="true"` の領域も除外します。スクロール可能な領域は切り取り境界として扱い、影などの視覚効果は測定しません。本番・印刷ページには検査処理を含めません。

## 標準レイアウト

スライドの `layout` には `default`、`cover`、`statement` に加えて `two-cols`、`image-left`、`image-right`、`section`、`quote`、`center` を指定できます。MDX の `two-cols` では、空行で囲んだ `::right::` を単独行に書くと、前後が左右の列になります。

~~~mdx
---
layout: two-cols
---
## 左

左の内容

::right::

## 右

右の内容
~~~

画像レイアウトでは `image: ./assets/photo.jpg` または画像 URL を指定し、必要なら `image-alt: 画像の説明` を追加します。省略時は装飾画像として扱います。`section` は見出しと副題、`quote` は引用と出典に使えます。`center` は上下左右を中央揃えにし、`statement` は上下のみ中央揃えにします。テーマの `--hono-decks-column-gap`、`--hono-decks-image-width`、`--hono-decks-image-radius` で調整できます。列の区切りは MDX で利用できます。

## 別の端末からの操作と追従

Cloudflare Workers では `hono-decks/remote` を使ってライブ同期を有効にできます。Worker から `DeckRemoteRoom` をエクスポートし、Durable Object の binding と `remote.namespace`、`remote.authorize` を設定します。ルーム名の初期値はデッキの slug です。`session` で変更でき、`follow: false` にすると閲覧者は追従を停止した状態で開始します。発表者画面と `/:slug/remote` から操作でき、許可された閲覧者は発表位置への追従を停止・再開できます。Next と Previous の処理には発表者画面を開いておいてください。

リモート操作の画面は、スマートフォンを片手で使うことを想定しています。発表者ノートを画面いっぱいに表示し、親指の届く下部に大きな「次へ」と「前へ」、任意のスライドへ移動できるスライド一覧を置きます。上部には接続状態、発表位置、経過時間を表示し、発表時間を設定していれば残り時間とペースも表示します。タイマーは発表者画面の発表タイマーに連動します(開始・一時停止・リセットは発表者画面で行います)。時刻は利用できる環境では Temporal API(`Temporal.Now`)から取得し、未対応の環境では `Date.now()` を使います。Workers では `temporal` 互換性フラグで有効になります(互換性日付 2026-12-01 以降は既定で有効)。各端末は自分の時計で経過時間だけを測るため、発表者画面・ルーム・スマートフォンの時計のずれは表示に影響しません。表示中は Screen Wake Lock API で画面のスリープを防ぎ、対応端末ではタップ時に短く振動します。

発表者画面の操作バーには **QR** ボタンがあります。押すと `/:slug/remote` の絶対 URL(`lang` などのクエリは維持)を QR コードとリンクで表示し、スマートフォンで読み取るだけでリモート操作の画面を開けます。スマートフォン側も同じ発表者の認可を通る必要があります。Cookie でログインする構成では、`remote.url({ c, slug, url })` で有効期限の短い署名付きリンクを返してください。スマートフォンから `localhost` には接続できないため、開発中はこのフックで LAN のアドレスやトンネルのホストに置き換えられます。

ルームは WebSocket Hibernation API を使うため、通信のないルームはメモリから退避され、実行時間の課金は発生しません。保存するのは現在の発表位置だけです。最後の接続が閉じるとアラームを設定し、1 時間以内に再接続がなければルームのストレージをすべて削除します。削除後は何も残りません。時間はサブクラスで変更できます(`class Room extends DeckRemoteRoom { idleTimeoutMs = 10 * 60 * 1000 }`)。位置が保存されていないルームでは、スライド 1 に戻さず最初に接続した発表者の位置を引き継ぎます。

WebSocket の接続ごとに認可します。presenter は操作でき、follower が受け取るのは位置情報だけです。リモコン画面には発表者だけに許可するノートが含まれ、ソケットには位置とコマンドだけを送ります。メッセージは検証し、1 KB と接続ごとの送信頻度を制限します。異なるオリジンからのブラウザー接続は拒否します。remote の認可はデッキ全体の保護ではありません。発表者画面などノートを含む経路も別途保護してください。HTTPS と安全なセッション Cookie を使い、認証済みコンテンツをキャッシュしないようにします。CSP の `connect-src` には必要に応じて `wss:` または `ws:` を許可してください。同一オリジンはブラウザーによっては `'self'` で許可されます。binding、migration、認可の例はレシピを参照してください。


ビューアーでは、左右矢印、Page Up / Page Down、Space / Shift + Space、Home、End でスライドを移動できます。`F` で全画面、`O` でオーバービュー（有効な場合）、`T` で目次、`?` でショートカット一覧を開きます。目次ボタンからスライドを選択でき、Esc で目次やヘルプを閉じます。スライド上で約2.5秒操作がないとコントロールが隠れ、操作すると再表示されます。常に表示するには `viewer.controls.autoHide: false` を指定します。

## UIの言語と文言

標準UIの言語は解決済みの `document.lang` に従います（画面別の設定も適用され、既定値は `ja`）。`ja-JP` などは日本語、それ以外は英語を使用します。実行時オプションで言語ごとに文言を上書きできます。

```ts
createDecks({
  document: { lang: "ja" },
  messages: { ja: { previous: "戻る" }, en: { previous: "Back" } },
});
```

`slidePosition` と `progressText` には `{current}` と `{total}`、`slideCount` と `slideCountOne` には `{count}` を指定できます。ビューアーの操作では既存の `viewer.controls.labels` が優先されます。独自画面向けに `DeckMessages`、`resolveMessages`、`formatMessage` も公開しています。
