import { describe, expect, it } from 'vitest';

import { isOutOfBounds, isSelectionCapped, isSelectionMode, nextSelection, resolveRangePress } from './selection';

const d = (day: number) => new Date(2026, 0, day);

describe(isSelectionMode, () => {
  it('accepts the three modes only', () => {
    expect(isSelectionMode('range')).toBe(true);
    expect(isSelectionMode('weekly')).toBe(false);
  });
});

describe(isOutOfBounds, () => {
  it('checks min and max inclusively', () => {
    expect(isOutOfBounds(d(5), d(10))).toBe(true);
    expect(isOutOfBounds(d(15), undefined, d(10))).toBe(true);
    expect(isOutOfBounds(d(10), d(10), d(10))).toBe(false);
    expect(isOutOfBounds(d(10))).toBe(false);
  });
});

describe(nextSelection, () => {
  it('single replaces the selection', () => {
    expect(nextSelection('single', [d(1)], d(2), 10)).toStrictEqual([d(2)]);
  });

  it('multiple toggles, sorts, and respects the limit', () => {
    expect(nextSelection('multiple', [d(3)], d(1), 10)).toStrictEqual([d(1), d(3)]);
    expect(nextSelection('multiple', [d(1), d(3)], d(1), 10)).toStrictEqual([d(3)]);
    expect(nextSelection('multiple', [d(1), d(3)], d(5), 2)).toBeNull();
  });

  it('range starts, completes in order, and cancels on the same day', () => {
    expect(nextSelection('range', [], d(4), 10)).toStrictEqual([d(4)]);
    expect(nextSelection('range', [d(4), d(6)], d(8), 10)).toStrictEqual([d(8)]);
    expect(nextSelection('range', [d(4)], d(8), 10)).toStrictEqual([d(4), d(8)]);
    expect(nextSelection('range', [d(4)], d(2), 10)).toStrictEqual([d(2), d(4)]);
    expect(nextSelection('range', [d(4)], d(4), 10)).toStrictEqual([]);
    expect(nextSelection('range', [d(1), d(2), d(3)], d(4), 10)).toBeNull();
  });
});

describe(resolveRangePress, () => {
  it('begins a new range without a start or with a completed range', () => {
    expect(resolveRangePress(null, null, d(3))).toStrictEqual({ kind: 'begin' });
    expect(resolveRangePress(d(1), d(5), d(3))).toStrictEqual({ kind: 'begin' });
  });

  it('commits in chronological order', () => {
    expect(resolveRangePress(d(4), null, d(8))).toStrictEqual({ kind: 'commit', start: d(4), end: d(8) });
    expect(resolveRangePress(d(4), null, d(2))).toStrictEqual({ kind: 'commit', start: d(2), end: d(4) });
  });

  it('cancels when the start day is pressed again', () => {
    expect(resolveRangePress(d(4), null, d(4))).toStrictEqual({ kind: 'cancel' });
  });
});

describe(isSelectionCapped, () => {
  it('caps only multiple mode, at the limit', () => {
    expect(isSelectionCapped('multiple', 3, 3)).toBe(true);
    expect(isSelectionCapped('multiple', 2, 3)).toBe(false);
    expect(isSelectionCapped('range', 5, 3)).toBe(false);
  });
});
