import { layer } from "./style-layers";
import { warningStyle } from "./warning-style";

export const PRESENTATION_DESIGN_WIDTH = 1920;
export const PRESENTATION_DESIGN_HEIGHT = 1080;

export function presentationDesignCssVariables(): string {
  return `--hono-decks-width:${PRESENTATION_DESIGN_WIDTH}px;--hono-decks-height:${PRESENTATION_DESIGN_HEIGHT}px`;
}

/** Layered stylesheet for the slide render, presentation, print, and presenter pages. */
export function basePresentationStyle(): string {
  return [
    layer("base", PRESENTATION_BASE),
    layer("components", presentationComponentsStyle()),
    layer("runtime", presentationRuntimeStyle()),
  ].join("\n");
}

/** Tokens, page defaults, and slide typography. Overridden by any theme. */
const PRESENTATION_BASE = `
:root{color-scheme:light;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:32px;--hono-decks-transition-duration:.24s;--hono-decks-transition-easing:ease;--hono-decks-background:#fff;--hono-decks-color:#172033;--hono-decks-muted-color:#475569;--hono-decks-accent-color:#0369a1;--hono-decks-border-color:#cbd5e1;--hono-decks-inline-code-background:#f1f5f9;--hono-decks-code-background:#f1f5f9;--hono-decks-card-background:#f1f5f9;--hono-decks-card-image-background:#e2e8f0;--hono-decks-warning-background:#fef3c7;--hono-decks-warning-color:#854d0e;background:var(--hono-decks-background);color:var(--hono-decks-color)}
.slide{box-sizing:border-box;background:var(--hono-decks-background);color:var(--hono-decks-color);padding:1.8rem}
.hono-decks-slide-content{width:100%;height:100%}
.slide.layout-two-cols>.hono-decks-slide-content:has(>.hono-decks-column){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:var(--hono-decks-column-gap,2rem);align-content:center}
.slide.layout-image-left>.hono-decks-slide-content:has(>.hono-decks-layout-image),.slide.layout-image-right>.hono-decks-slide-content:has(>.hono-decks-layout-image){display:grid;grid-template-columns:var(--hono-decks-image-width,45%) minmax(0,1fr);gap:var(--hono-decks-column-gap,2rem);align-items:center;height:100%}
.slide.layout-image-right>.hono-decks-slide-content:has(>.hono-decks-layout-image){grid-template-columns:minmax(0,1fr) var(--hono-decks-image-width,45%)}
.slide.layout-image-right .hono-decks-layout-image{order:2}
.hono-decks-layout-image{height:100%;min-height:0}
.hono-decks-layout-image img{width:100%;height:100%;object-fit:cover;border-radius:var(--hono-decks-image-radius,.5rem)}
.slide.layout-section>.hono-decks-slide-content,.slide.layout-quote>.hono-decks-slide-content,.slide.layout-center>.hono-decks-slide-content{display:flex;flex-direction:column;justify-content:center;height:100%}
.slide.layout-section h1{font-size:var(--hono-decks-section-title-size,3rem);color:var(--hono-decks-accent-color)}
.slide.layout-quote blockquote{font-size:var(--hono-decks-quote-size,1.8rem);border-left:.16rem solid var(--hono-decks-accent-color);padding-left:1rem;margin-left:0}
.slide.layout-center>.hono-decks-slide-content{align-items:center;text-align:center}
.slide.layout-cover,.slide.layout-statement{display:flex;flex-direction:column;justify-content:center}
.slide.layout-cover>.hono-decks-slide-content,.slide.layout-statement>.hono-decks-slide-content{display:flex;flex-direction:column;justify-content:center}
.slide code{font-family:"SFMono-Regular","Cascadia Code","Liberation Mono",Menlo,Consolas,monospace;font-size:.9em;line-height:1.45}
.slide :not(pre)>code{border-radius:6px;background:var(--hono-decks-inline-code-background);padding:.12em .34em}
.slide pre{max-width:100%;overflow:auto;box-sizing:border-box;border:1px solid var(--hono-decks-border-color);border-radius:8px;background:var(--hono-decks-code-background);padding:1rem;tab-size:2;white-space:pre}
.slide pre code{display:block;min-width:max-content;background:transparent;padding:0}
.slide table{width:100%;margin:1rem 0;border-collapse:collapse}
.slide th,.slide td{border:1px solid var(--hono-decks-border-color);padding:.4em .75em;text-align:left}
.slide th{background:var(--hono-decks-card-background);font-weight:700}
.slide del{color:var(--hono-decks-muted-color)}
.slide li.task-list-item{list-style:none;margin-left:-1.4em}
.slide li.task-list-item input[type=checkbox]{margin-right:.5em;vertical-align:middle}
@media print{:root{color-scheme:light;color:#000}.slide{padding:0;box-shadow:none}.hono-decks-slide-content{padding:1.8rem}}`;

function presentationComponentsStyle(): string {
  return `
.hono-decks-code-block{margin:1rem 0;max-width:100%}
.hono-decks-code-caption{display:inline-flex;margin:0 0 .4rem;border:1px solid var(--hono-decks-border-color);border-radius:6px;padding:.2rem .5rem;background:var(--hono-decks-inline-code-background);color:var(--hono-decks-muted-color);font-size:.82rem}
.hono-decks-embed-frame{margin:1rem 0;max-width:100%}
.hono-decks-embed-viewport{width:min(100%,72rem);overflow:hidden}
.hono-decks-embed-viewport iframe{display:block;width:100%;height:100%;border:0}
.hono-decks-embed-print-poster{display:block;width:100%;height:100%;object-fit:cover}
.hono-decks-embed-fallback{margin:.45rem 0 0;color:var(--hono-decks-muted-color);font-size:.84rem}
.hono-decks-embed-fallback a{color:inherit}
.hono-decks-social-embed{margin:1rem 0;max-width:min(100%,42rem)}
.hono-decks-social-card{margin:0;border:1px solid var(--hono-decks-border-color);border-radius:8px;background:var(--hono-decks-card-background);padding:1rem}
.hono-decks-social-card p{margin:0 0 .75rem;line-height:1.55}
.hono-decks-social-card footer{display:flex;flex-wrap:wrap;gap:.65rem;align-items:center;color:var(--hono-decks-muted-color);font-size:.9rem}
.hono-decks-social-card a{color:inherit}
.hono-decks-tweet-embed{margin:1rem 0;max-width:min(100%,42rem)}
.hono-decks-tweet-embed .twitter-tweet{margin:0;border:1px solid var(--hono-decks-border-color);border-radius:8px;background:var(--hono-decks-card-background);padding:1rem}
.hono-decks-tweet-embed .twitter-tweet a{color:inherit}
.hono-decks-link-card{margin:1rem 0;max-width:min(100%,42rem)}
.hono-decks-link-card-anchor{display:grid;grid-template-columns:minmax(9rem,32%) minmax(0,1fr);gap:.75rem;align-items:stretch;border:1px solid var(--hono-decks-border-color);border-radius:8px;background:var(--hono-decks-card-background);padding:1rem;color:inherit;text-decoration:none}
.hono-decks-link-card-body{display:grid;gap:.35rem;min-width:0}
.hono-decks-link-card-image{width:100%;height:100%;max-height:10rem;aspect-ratio:16/9;object-fit:cover;border-radius:6px;background:var(--hono-decks-card-image-background)}
.hono-decks-link-card-site{color:var(--hono-decks-accent-color);font-size:.8rem;text-transform:uppercase}
.hono-decks-link-card-title{font-weight:700}
.hono-decks-link-card-description{color:var(--hono-decks-muted-color);line-height:1.45}
.hono-decks-link-card-label{color:var(--hono-decks-accent-color);font-size:.88rem}
.mdx-hero{height:100%;display:grid;grid-template-columns:minmax(0,1fr) minmax(280px,42%);gap:1.8rem;align-items:center}
.mdx-hero:not(.has-image){grid-template-columns:1fr}
.mdx-hero-copy{min-width:0}
.mdx-hero-eyebrow{margin:0 0 .75rem;color:var(--hono-decks-accent-color);text-transform:uppercase;font-size:.85rem;letter-spacing:0}
.mdx-hero h1{margin:0;font-size:3rem;line-height:1.02}
.mdx-hero-subtitle{margin:1rem 0 0;font-size:1.125rem;line-height:1.45;color:var(--hono-decks-muted-color)}
.mdx-hero-image{width:100%;height:auto;max-height:756px;object-fit:contain;border-radius:8px}
[data-hono-decks-fire]{--fire-duration:.18s;--fire-easing:ease;--fire-opacity:0;--fire-transform:translateY(.35rem);--fire-filter:none}
[data-fire-effect=none]{--fire-duration:0s;--fire-transform:none}
[data-fire-effect=fade]{--fire-transform:none}
[data-fire-effect=fade-up]{--fire-transform:translateY(.85rem)}
[data-fire-effect=scale]{--fire-transform:scale(.96)}
body[data-presenter-mode] .speaker-notes{display:block;margin-top:1rem;padding:.75rem;border-radius:8px;background:var(--hono-decks-card-image-background)}
.hono-decks-warnings{margin:1rem;padding:.75rem;border-radius:14px;background:var(--hono-decks-warning-background);color:var(--hono-decks-warning-color)}
${warningStyle()}`;
}

/** Slide stacking, transitions, step reveals, fitting, and print layout. Themes cannot override these. */
function presentationRuntimeStyle(): string {
  return `
:root{${presentationDesignCssVariables()}}
html,body{margin:0;width:100%;height:100%;overflow:hidden}
.hono-decks-stage{width:100vw;height:100vh;overflow:hidden;position:relative;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);place-items:start}
.hono-decks-deck{display:grid;gap:1rem;width:var(--hono-decks-width);height:var(--hono-decks-height);box-sizing:border-box;transform-origin:left top}
.slide{aspect-ratio:16/9;overflow:hidden}
.hono-decks-embed-print-fallback,.hono-decks-tweet-print-fallback{display:none}
[data-hono-decks-fire]{visibility:visible;opacity:1;transform:none;filter:none;transition:visibility 0s linear 0s,opacity var(--fire-duration) var(--fire-easing),transform var(--fire-duration) var(--fire-easing),filter var(--fire-duration) var(--fire-easing)}
[data-hono-decks-fire][data-fire-hidden]{visibility:hidden;opacity:var(--fire-opacity);transform:var(--fire-transform);filter:var(--fire-filter);transition-delay:var(--fire-duration),0s,0s,0s}
body:not([data-overview-mode]) .hono-decks-deck{position:relative}
body:not([data-overview-mode]) .slide{position:absolute;inset:0;width:100%;height:100%}
.slide[data-active-transition]{transition:opacity var(--hono-decks-active-transition-duration,var(--hono-decks-slide-transition-duration,var(--hono-decks-transition-duration))) var(--hono-decks-active-transition-easing,var(--hono-decks-slide-transition-easing,var(--hono-decks-transition-easing))),transform var(--hono-decks-active-transition-duration,var(--hono-decks-slide-transition-duration,var(--hono-decks-transition-duration))) var(--hono-decks-active-transition-easing,var(--hono-decks-slide-transition-easing,var(--hono-decks-transition-easing)));will-change:opacity,transform}
.slide[data-slide-state="inactive"]{visibility:hidden;pointer-events:none}
.slide[data-slide-state="active"]{visibility:visible;opacity:1;transform:none}
/* Only the upper layer fades. The lower slide stays opaque in either navigation direction. */
.slide[data-active-transition="fade"][data-slide-state="entering"],.slide[data-active-transition="view-transition"][data-slide-state="entering"]{opacity:0}
.slide:is([data-active-transition="fade"],[data-active-transition="view-transition"])[data-slide-state="active"]{z-index:1}
.slide:is([data-active-transition="fade"],[data-active-transition="view-transition"])[data-slide-state="leaving"]{opacity:1;z-index:0;pointer-events:none}
.slide[data-active-transition="fade-out"][data-slide-state="entering"]{opacity:1;z-index:0}
.slide[data-active-transition="fade-out"][data-slide-state="active"]{z-index:1}
.slide[data-active-transition="fade-out"][data-slide-state="leaving"]{opacity:0;z-index:2;pointer-events:none}
.slide[data-active-transition="slide-left"][data-slide-direction="forward"][data-slide-state="entering"],.slide[data-active-transition="slide-right"][data-slide-direction="backward"][data-slide-state="leaving"]{transform:translate3d(calc(100% - var(--hono-decks-transition-overlap,1px)),0,0)}
.slide[data-active-transition="slide-left"][data-slide-direction="forward"][data-slide-state="leaving"],.slide[data-active-transition="slide-right"][data-slide-direction="backward"][data-slide-state="entering"]{transform:translate3d(calc(-100% + var(--hono-decks-transition-overlap,1px)),0,0)}
.slide[data-active-transition="slide-left"][data-slide-direction="backward"][data-slide-state="entering"],.slide[data-active-transition="slide-right"][data-slide-direction="forward"][data-slide-state="leaving"]{transform:translate3d(calc(-100% + var(--hono-decks-transition-overlap,1px)),0,0)}
.slide[data-active-transition="slide-left"][data-slide-direction="backward"][data-slide-state="leaving"],.slide[data-active-transition="slide-right"][data-slide-direction="forward"][data-slide-state="entering"]{transform:translate3d(calc(100% - var(--hono-decks-transition-overlap,1px)),0,0)}
.slide[data-active-transition="slide-up"][data-slide-direction="forward"][data-slide-state="entering"],.slide[data-active-transition="slide-down"][data-slide-direction="backward"][data-slide-state="leaving"]{transform:translate3d(0,calc(100% - var(--hono-decks-transition-overlap,1px)),0)}
.slide[data-active-transition="slide-up"][data-slide-direction="forward"][data-slide-state="leaving"],.slide[data-active-transition="slide-down"][data-slide-direction="backward"][data-slide-state="entering"]{transform:translate3d(0,calc(-100% + var(--hono-decks-transition-overlap,1px)),0)}
.slide[data-active-transition="slide-up"][data-slide-direction="backward"][data-slide-state="entering"],.slide[data-active-transition="slide-down"][data-slide-direction="forward"][data-slide-state="leaving"]{transform:translate3d(0,calc(-100% + var(--hono-decks-transition-overlap,1px)),0)}
.slide[data-active-transition="slide-up"][data-slide-direction="backward"][data-slide-state="leaving"],.slide[data-active-transition="slide-down"][data-slide-direction="forward"][data-slide-state="entering"]{transform:translate3d(0,calc(100% - var(--hono-decks-transition-overlap,1px)),0)}
body:not([data-overview-mode]) .slide[hidden]{display:none}
body[data-overview-mode] .hono-decks-deck{grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}
body[data-overview-mode] .slide{cursor:pointer}
@media screen{html[data-hono-decks-print-preview]{width:auto;height:auto;min-height:100%;overflow:visible}
body[data-hono-decks-print-preview]{min-height:100vh;overflow:auto;color-scheme:light;color:#000;--hono-decks-print-gap:6mm;--hono-decks-print-slot-height:80mm;--hono-decks-print-scale:.28}
body[data-hono-decks-print-preview] .hono-decks-stage{display:block;width:auto;height:auto;min-height:100vh;overflow:visible;padding:12mm 0;box-sizing:border-box}
@supports (transform:scale(calc(100cqw / 1px))){
body[data-hono-decks-print-preview] .hono-decks-stage{container-type:inline-size}
body[data-hono-decks-print-preview] .hono-decks-deck{--hono-decks-print-slot-height:min(80mm,calc((100cqw - 24px) * 9 / 16));--hono-decks-print-scale:calc(var(--hono-decks-print-slot-height) / var(--hono-decks-height))}}
body[data-hono-decks-print-preview] .hono-decks-deck{display:grid;grid-template-columns:minmax(0,1fr);grid-auto-rows:var(--hono-decks-print-slot-height);gap:var(--hono-decks-print-gap);width:calc(var(--hono-decks-print-slot-height) * 16 / 9);max-width:calc(100vw - 24px);height:auto;margin:0 auto;transform:none!important}
body[data-hono-decks-print-preview] .slide{position:relative;width:100%;max-width:100%;height:var(--hono-decks-print-slot-height);aspect-ratio:16/9;justify-self:center;align-self:center;padding:0;box-shadow:0 2px 10px rgba(15,23,42,.16);transition:none!important;transform:none!important}
body[data-hono-decks-print-preview] .slide.layout-cover,body[data-hono-decks-print-preview] .slide.layout-statement{display:block}
body[data-hono-decks-print-preview] .hono-decks-slide-content{width:var(--hono-decks-width);height:var(--hono-decks-height);box-sizing:border-box;padding:1.8rem;transform:scale(var(--hono-decks-print-scale));transform-origin:left top;overflow:hidden}
body[data-hono-decks-print-preview]:not([data-overview-mode]) .slide[hidden]{display:block!important}
body[data-hono-decks-print-preview] .slide[data-slide-state]{visibility:visible!important;opacity:1!important;transform:none!important}
body[data-hono-decks-print-preview] [data-hono-decks-fire]{visibility:visible!important;opacity:1!important;transform:none!important;filter:none!important}}
@page{size:A4 portrait;margin:12mm}
@media print{:root{--hono-decks-print-gap:6mm;--hono-decks-print-slot-height:80mm;--hono-decks-print-scale:.28}html,body{width:auto;height:auto;overflow:visible}.hono-decks-stage{display:block;width:auto;height:auto;overflow:visible}.hono-decks-deck{display:grid;grid-template-columns:1fr;grid-auto-rows:var(--hono-decks-print-slot-height);gap:var(--hono-decks-print-gap);width:calc(var(--hono-decks-print-slot-height) * 16 / 9);height:auto;margin:0 auto;transform:none!important}body:not([data-overview-mode]) .slide{position:relative}.slide{position:relative;width:100%;max-width:100%;height:var(--hono-decks-print-slot-height);aspect-ratio:16/9;justify-self:center;align-self:center;page-break-after:auto;break-after:auto;break-inside:avoid;transition:none!important;transform:none!important}.slide.layout-cover,.slide.layout-statement{display:block}.hono-decks-slide-content{position:absolute;inset:0 auto auto 0;width:var(--hono-decks-width);height:var(--hono-decks-height);box-sizing:border-box;zoom:var(--hono-decks-print-scale);overflow:hidden}.slide:nth-of-type(3n):not(:last-child){page-break-after:always;break-after:page}body:not([data-overview-mode]) .slide[hidden]{display:block!important}.slide[data-slide-state]{visibility:visible!important;opacity:1!important;transform:none!important}[data-hono-decks-fire]{visibility:visible!important;opacity:1!important;transform:none!important;filter:none!important}}
@media print{.hono-decks-embed-viewport iframe,.hono-decks-tweet-embed iframe,.hono-decks-tweet-embed .twitter-tweet{display:none!important}.hono-decks-embed-print-fallback{display:grid;width:100%;height:100%;place-items:center;overflow:hidden;background:var(--hono-decks-card-background);color:var(--hono-decks-accent-color);text-decoration:none}.hono-decks-embed-print-fallback:has(.hono-decks-embed-print-poster){display:block}.hono-decks-embed-print-poster+span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}.hono-decks-tweet-print-fallback{display:flex;min-height:12rem;align-items:center;justify-content:center;border:1px solid var(--hono-decks-border-color);border-radius:8px;background:var(--hono-decks-card-background);color:var(--hono-decks-accent-color);text-decoration:none}}
@media (prefers-reduced-motion: reduce){*,*::before,*::after{scroll-behavior:auto!important;animation-duration:.001ms!important;animation-iteration-count:1!important;transition-duration:.001ms!important;transition-delay:0s!important}.slide[data-active-transition]{transform:none!important}}`;
}
