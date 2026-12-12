/** Screen-only states. The preview scope contributes no specificity to the slide rules. */
export const transitionStyle = `
@media (prefers-reduced-motion:no-preference){
:where(body:not([data-hono-decks-print-preview])) .slide{
/* Only the upper layer fades. The lower slide stays opaque in either navigation direction. */
&[data-active-transition="fade"][data-slide-state="entering"],&[data-active-transition="view-transition"][data-slide-state="entering"]{opacity:0}
&:is([data-active-transition="fade"],[data-active-transition="view-transition"])[data-slide-state="active"]{z-index:1}
&:is([data-active-transition="fade"],[data-active-transition="view-transition"])[data-slide-state="leaving"]{opacity:1;z-index:0;pointer-events:none}
&[data-active-transition="fade-out"][data-slide-state="entering"]{opacity:1;z-index:0}
&[data-active-transition="fade-out"][data-slide-state="active"]{z-index:1}
&[data-active-transition="fade-out"][data-slide-state="leaving"]{opacity:0;z-index:2;pointer-events:none}
&[data-active-transition="slide-left"][data-slide-direction="forward"][data-slide-state="entering"],
&[data-active-transition="slide-right"][data-slide-direction="backward"][data-slide-state="leaving"],
&[data-active-transition="slide-left"][data-slide-direction="backward"][data-slide-state="leaving"],
&[data-active-transition="slide-right"][data-slide-direction="forward"][data-slide-state="entering"]{transform:translate3d(calc(100% - var(--hono-decks-transition-overlap,1px)),0,0)}
&[data-active-transition="slide-left"][data-slide-direction="forward"][data-slide-state="leaving"],
&[data-active-transition="slide-right"][data-slide-direction="backward"][data-slide-state="entering"],
&[data-active-transition="slide-left"][data-slide-direction="backward"][data-slide-state="entering"],
&[data-active-transition="slide-right"][data-slide-direction="forward"][data-slide-state="leaving"]{transform:translate3d(calc(-100% + var(--hono-decks-transition-overlap,1px)),0,0)}
&[data-active-transition="slide-up"][data-slide-direction="forward"][data-slide-state="entering"],
&[data-active-transition="slide-down"][data-slide-direction="backward"][data-slide-state="leaving"],
&[data-active-transition="slide-up"][data-slide-direction="backward"][data-slide-state="leaving"],
&[data-active-transition="slide-down"][data-slide-direction="forward"][data-slide-state="entering"]{transform:translate3d(0,calc(100% - var(--hono-decks-transition-overlap,1px)),0)}
&[data-active-transition="slide-up"][data-slide-direction="forward"][data-slide-state="leaving"],
&[data-active-transition="slide-down"][data-slide-direction="backward"][data-slide-state="entering"],
&[data-active-transition="slide-up"][data-slide-direction="backward"][data-slide-state="entering"],
&[data-active-transition="slide-down"][data-slide-direction="forward"][data-slide-state="leaving"]{transform:translate3d(0,calc(-100% + var(--hono-decks-transition-overlap,1px)),0)}
}
}`;
