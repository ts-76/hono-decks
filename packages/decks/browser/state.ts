import { signal, computed, batch, effect } from "hono/jsx/signal";
export interface Snapshot {
  index: number;
  slideCount: number;
  stepIndex: number;
  stepCount: number;
}
export function createViewerState(render: (value: Snapshot) => void) {
  const slide = signal({ index: 0, slideCount: 1 });
  const step = signal({ stepIndex: 0, stepCount: 0 });
  const snapshot = computed(() => ({ ...slide.value, ...step.value }));
  let initial = true;
  const dispose = effect(() => {
    const value = snapshot.value;
    if (!initial) render(value);
    initial = false;
  });
  return {
    dispose,
    getSnapshot: () => snapshot.peek(),
    sync({
      index,
      slideCount,
      stepIndex = 0,
      stepCount = 0,
    }: Pick<Snapshot, "index" | "slideCount"> & Partial<Snapshot>) {
      if (
        !Number.isSafeInteger(index) ||
        !Number.isSafeInteger(slideCount) ||
        index < 0 ||
        index >= slideCount ||
        !Number.isSafeInteger(stepIndex) ||
        stepIndex < 0 ||
        !Number.isSafeInteger(stepCount) ||
        stepCount < 0 ||
        stepIndex > stepCount
      )
        return;
      batch(() => {
        slide.value = { index, slideCount };
        step.value = { stepIndex, stepCount };
      });
    },
  };
}
