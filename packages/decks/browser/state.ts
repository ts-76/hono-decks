export interface Snapshot {
  index: number;
  slideCount: number;
  stepIndex: number;
  stepCount: number;
}
export function createViewerState(render: (value: Snapshot) => void) {
  let current: Snapshot = { index: 0, slideCount: 1, stepIndex: 0, stepCount: 0 };
  return {
    getSnapshot: () => current,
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
      current = { index, slideCount, stepIndex, stepCount };
      render(current);
    },
  };
}
