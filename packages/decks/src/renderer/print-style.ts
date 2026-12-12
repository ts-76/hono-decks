/** Screen previews scale the canvas. Paper uses zoom so pagination follows the scaled size. */
export const printStyle = `
@media screen{html[data-hono-decks-print-preview]{width:auto;height:auto;min-height:100%;overflow:visible}
body[data-hono-decks-print-preview]{min-height:100vh;overflow:auto;color-scheme:light;color:#000;--hono-decks-print-gap:6mm;--hono-decks-print-slot-height:80mm;--hono-decks-print-scale:.28}
body[data-hono-decks-print-preview] .hono-decks-stage{display:block;width:auto;height:auto;min-height:100vh;overflow:visible;padding:12mm 0;box-sizing:border-box}
@supports (transform:scale(calc(100cqw / 1px))){
body[data-hono-decks-print-preview] .hono-decks-stage{container-type:inline-size}
body[data-hono-decks-print-preview] .hono-decks-deck{--hono-decks-print-slot-height:min(80mm,calc((100cqw - 24px) * 9 / 16));--hono-decks-print-scale:calc(var(--hono-decks-print-slot-height) / var(--hono-decks-height))}}
body[data-hono-decks-print-preview] .hono-decks-deck{display:grid;grid-template-columns:minmax(0,1fr);grid-auto-rows:var(--hono-decks-print-slot-height);gap:var(--hono-decks-print-gap);width:calc(var(--hono-decks-print-slot-height) * 16 / 9);max-width:calc(100vw - 24px);height:auto;margin:0 auto;transform:none}
body[data-hono-decks-print-preview] .slide{position:relative;width:100%;max-width:100%;height:var(--hono-decks-print-slot-height);aspect-ratio:16/9;justify-self:center;align-self:center;padding:0;box-shadow:0 2px 10px rgba(15,23,42,.16);transition:none;transform:none}
body[data-hono-decks-print-preview] .slide.layout-cover,body[data-hono-decks-print-preview] .slide.layout-statement{display:block}
body[data-hono-decks-print-preview] .hono-decks-slide-content{width:var(--hono-decks-width);height:var(--hono-decks-height);box-sizing:border-box;padding:1.8rem;transform:scale(var(--hono-decks-print-scale));transform-origin:left top;overflow:hidden}
body[data-hono-decks-print-preview]:not([data-overview-mode]) .slide[hidden]{display:block}
body[data-hono-decks-print-preview] .slide[data-slide-state]{visibility:visible;opacity:1;transform:none}
body[data-hono-decks-print-preview] [data-hono-decks-fire]{visibility:visible;opacity:1;transform:none;filter:none}}
@page{size:A4 portrait;margin:12mm}
@media print{:root{--hono-decks-print-gap:6mm;--hono-decks-print-slot-height:80mm;--hono-decks-print-scale:.28}html,body{width:auto;height:auto;overflow:visible}
.hono-decks-stage{display:block;width:auto;height:auto;overflow:visible}
.hono-decks-deck{display:grid;grid-template-columns:1fr;grid-auto-rows:var(--hono-decks-print-slot-height);gap:var(--hono-decks-print-gap);width:calc(var(--hono-decks-print-slot-height) * 16 / 9);height:auto;margin:0 auto;transform:none}
.slide{position:relative;width:100%;max-width:100%;height:var(--hono-decks-print-slot-height);aspect-ratio:16/9;justify-self:center;align-self:center;page-break-after:auto;break-after:auto;break-inside:avoid;transition:none;transform:none}
.slide.layout-cover,.slide.layout-statement{display:block}
.hono-decks-slide-content{position:absolute;inset:0 auto auto 0;width:var(--hono-decks-width);height:var(--hono-decks-height);box-sizing:border-box;zoom:var(--hono-decks-print-scale);overflow:hidden}
.slide:nth-of-type(3n):not(:last-child){page-break-after:always;break-after:page}
body:not([data-overview-mode]) .slide[hidden]{display:block}
.slide[data-slide-state]{visibility:visible;opacity:1;transform:none}
[data-hono-decks-fire]{visibility:visible;opacity:1;transform:none;filter:none}}
@media print{.hono-decks-embed-viewport iframe,.hono-decks-tweet-embed iframe,.hono-decks-tweet-embed .twitter-tweet{display:none}
.hono-decks-embed-print-fallback{display:grid;width:100%;height:100%;place-items:center;overflow:hidden;background:var(--hono-decks-card-background);color:var(--hono-decks-accent-color);text-decoration:none}
.hono-decks-embed-print-fallback:has(.hono-decks-embed-print-poster){display:block}
.hono-decks-embed-print-poster+span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.hono-decks-tweet-print-fallback{display:flex;min-height:12rem;align-items:center;justify-content:center;border:1px solid var(--hono-decks-border-color);border-radius:8px;background:var(--hono-decks-card-background);color:var(--hono-decks-accent-color);text-decoration:none}}`;
