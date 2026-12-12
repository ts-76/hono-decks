interface Timing {
  duration: string;
  easing: string;
}
function activeTransitionTiming(slide: HTMLElement) {
  const style = getComputedStyle(slide);
  return {
    duration: style.getPropertyValue("--hono-decks-slide-transition-duration").trim(),
    easing: style.getPropertyValue("--hono-decks-slide-transition-easing").trim(),
  };
}

function applyActiveTransitionTiming(slide: HTMLElement, timing?: Timing) {
  if (timing?.duration) {
    slide.style.setProperty("--hono-decks-active-transition-duration", timing.duration);
  } else {
    slide.style.removeProperty("--hono-decks-active-transition-duration");
  }
  if (timing?.easing) {
    slide.style.setProperty("--hono-decks-active-transition-easing", timing.easing);
  } else {
    slide.style.removeProperty("--hono-decks-active-transition-easing");
  }
}

function setSlideState(
  slide: HTMLElement | undefined,
  state: string,
  direction?: string,
  transition?: string,
  timing?: Timing,
) {
  if (!slide) return;
  slide.setAttribute("data-slide-state", state);
  if (transition && transition !== "none" && state !== "inactive") {
    slide.setAttribute("data-active-transition", transition);
    applyActiveTransitionTiming(slide, timing);
  } else {
    slide.removeAttribute("data-active-transition");
    applyActiveTransitionTiming(slide);
  }
  if (direction) {
    slide.setAttribute("data-slide-direction", direction);
  } else {
    slide.removeAttribute("data-slide-direction");
  }
  slide.hidden = state === "inactive";
}

function transitionForSlide(slide?: HTMLElement) {
  return slide?.getAttribute("data-transition") || "fade";
}

function parseCssTime(value: string) {
  const time = value.trim();
  if (!time) return Number.NaN;
  if (time.endsWith("ms")) return Number.parseFloat(time);
  if (time.endsWith("s")) return Number.parseFloat(time) * 1000;
  return Number.NaN;
}

function parseCssTimeList(value: string) {
  return value
    .split(",")
    .map(parseCssTime)
    .filter((time) => Number.isFinite(time));
}

function listValue(values: number[], index: number) {
  return values.length ? values[index % values.length] : 0;
}

function transitionDurationMs(slide?: HTMLElement) {
  if (!slide) return 240;
  const style = getComputedStyle(slide);
  const durations = parseCssTimeList(style.transitionDuration);
  const delays = parseCssTimeList(style.transitionDelay);
  const count = Math.max(durations.length, delays.length);
  if (count === 0) return 240;
  let max = 0;
  for (let index = 0; index < count; index += 1) {
    max = Math.max(max, listValue(durations, index) + listValue(delays, index));
  }
  return max;
}

function prefersReducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
}

export { activeTransitionTiming, setSlideState, transitionForSlide, transitionDurationMs, prefersReducedMotion };
