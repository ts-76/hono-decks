import { it, expect, vi } from "vite-plus/test";
import { createViewerState } from "../browser/state";
it("isolates viewers and commits one complete snapshot per valid frame", () => {
  const render = vi.fn();
  const viewer = createViewerState(render);
  const other = createViewerState(vi.fn());
  const snapshot = { index: 2, slideCount: 3, stepIndex: 1, stepCount: 2 };
  viewer.sync(snapshot);
  expect(render).toHaveBeenCalledExactlyOnceWith(snapshot);
  expect(viewer.getSnapshot()).toEqual(snapshot);
  expect(other.getSnapshot().index).toBe(0);
  for (const change of [
    { index: -1 },
    { index: 3 },
    { slideCount: 0 },
    { stepIndex: 3 },
    { stepCount: NaN },
    { index: 0.1 },
  ])
    viewer.sync({ ...snapshot, ...change });
  expect(render).toHaveBeenCalledTimes(1);
  expect(viewer.getSnapshot()).toEqual(snapshot);
  viewer.sync({ index: 0, slideCount: 2 });
  expect(viewer.getSnapshot()).toEqual({ index: 0, slideCount: 2, stepIndex: 0, stepCount: 0 });
});

it("stops the signal effect when an embedded viewer is removed", () => {
  const render = vi.fn();
  const viewer = createViewerState(render);
  viewer.sync({ index: 0, slideCount: 2 });
  viewer.dispose();
  viewer.sync({ index: 1, slideCount: 2 });
  expect(render).toHaveBeenCalledTimes(1);
});
