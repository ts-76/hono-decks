import { useEffect } from "hono/jsx/dom";
import { computed, signal } from "hono/jsx/signal";
interface Presentation {
  getSnapshot(): { index: number; slideCount: number; stepIndex: number; stepCount: number };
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
  const state = signal(presentation()?.getSnapshot() ?? { index: 0, slideCount: 1, stepIndex: 0, stepCount: 0 });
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
    step: computed(() => state.value.stepIndex),
    stepCount: computed(() => state.value.stepCount),
    isFirst: computed(() => state.value.index === 0 && state.value.stepIndex === 0),
    isLast: computed(
      () => state.value.index === state.value.slideCount - 1 && state.value.stepIndex === state.value.stepCount,
    ),
    next: () => presentation()?.command("next"),
    prev: () => presentation()?.command("previous"),
    goTo: (page: number) => {
      if (Number.isSafeInteger(page) && page >= 1 && page <= state.peek().slideCount)
        presentation()?.command("goTo", page - 1);
    },
  };
}
