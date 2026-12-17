import { describe, expect, it } from 'vitest';

import { collectMeasuredSizes, nodeRectOf } from './canvas-measure';

describe(collectMeasuredSizes, () => {
  it('keeps only nodes React Flow has measured to a real box', () => {
    const sizes = collectMeasuredSizes([
      { id: 'a', position: { x: 0, y: 0 }, measured: { width: 120, height: 80 } },
      { id: 'unmeasured', position: { x: 0, y: 0 } },
      { id: 'zero-width', position: { x: 0, y: 0 }, measured: { width: 0, height: 80 } },
      { id: 'zero-height', position: { x: 0, y: 0 }, measured: { width: 120, height: 0 } },
      { id: 'partial', position: { x: 0, y: 0 }, measured: { width: 120 } },
    ]);
    expect(sizes).toStrictEqual({ a: { width: 120, height: 80 } });
  });

  it('is empty for no nodes', () => {
    expect(collectMeasuredSizes([])).toStrictEqual({});
  });
});

describe(nodeRectOf, () => {
  it('prefers the measured box', () => {
    expect(
      nodeRectOf({ id: 'a', position: { x: 5, y: 6 }, width: 1, height: 2, measured: { width: 120, height: 80 } }),
    ).toStrictEqual({ id: 'a', rect: { x: 5, y: 6, width: 120, height: 80 } });
  });

  it('falls back to the declared box, then to empty', () => {
    expect(nodeRectOf({ id: 'b', position: { x: 0, y: 0 }, width: 10, height: 20 }).rect).toMatchObject({
      width: 10,
      height: 20,
    });
    expect(nodeRectOf({ id: 'c', position: { x: 0, y: 0 } }).rect).toMatchObject({ width: 0, height: 0 });
  });
});
