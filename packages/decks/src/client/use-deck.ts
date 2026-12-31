import { useEffect } from "hono/jsx/dom";
import { computed, signal } from "hono/jsx/signal";
interface Presentation {
  getSnapshot(): {
    index: number;
    slideCount: number;
    stepIndex: number;
    stepCount: number;
    title: string;
    isPlaying: boolean;
  };
  play(intervalMs?: number): void;
  pause(): void;
  subscribe(listener: () => void): () => void;
  command(action: "next" | "previous" | "goTo", index?: number): void;
}
function presentation() {
  return typeof window === "undefined"
    ? undefined
    : (window as Window & { __honoDecksPresentationRuntime?: Presentation }).__honoDecksPresentationRuntime;
}
/** @experimental Use inside a Hono DOM island in a presentation. Pages start at 1. */
export function useDeck() {
  const state = signal(
    presentation()?.getSnapshot() ?? {
      index: 0,
      slideCount: 1,
      stepIndex: 0,
      stepCount: 0,
      title: "",
      isPlaying: false,
    },
  );
  useEffect(() => {
    const runtime = presentation();
    if (!runtime) return;
    const sync = () => {
      state.value = runtime.getSnapshot();
    };
    sync();
    return runtime.subscribe(sync);
  }, []);
  return {
    page: computed(() => state.value.index + 1),
    count: computed(() => state.value.slideCount),
    /** Page fraction, matching the viewer progress bar. Reveals do not advance it. */
    progress: computed(() => (state.value.index + 1) / Math.max(1, state.value.slideCount)),
    title: computed(() => state.value.title),
    isPlaying: computed(() => state.value.isPlaying),
    step: computed(() => state.value.stepIndex),
    stepCount: computed(() => state.value.stepCount),
    isFirst: computed(() => state.value.index === 0 && state.value.stepIndex === 0),
    isLast: computed(
      () => state.value.index === state.value.slideCount - 1 && state.value.stepIndex === state.value.stepCount,
    ),
    /** Advance one reveal or slide every intervalMs (default 5000, minimum 1000). */
    play: (intervalMs?: number) => presentation()?.play(intervalMs),
    pause: () => presentation()?.pause(),
    next: () => presentation()?.command("next"),
    prev: () => presentation()?.command("previous"),
    goTo: (page: number) => {
      if (Number.isSafeInteger(page) && page >= 1 && page <= state.peek().slideCount)
        presentation()?.command("goTo", page - 1);
    },
  };
}
