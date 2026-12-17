import { describe, expect, it, vi } from 'vitest';

import { nextRatioForKey, presetTargetIndex, ratioAlongSpan, readPointerGeometry } from './rail-math';

describe(readPointerGeometry, () => {
  it('uses the bounding rect when available', () => {
    const apply = vi.fn<(left: number, top: number, width: number, height: number) => void>();
    const node = { getBoundingClientRect: () => ({ left: 10, top: 20, width: 100, height: 50 }) as DOMRect };
    readPointerGeometry(node, 30, 45, apply);
    expect(apply).toHaveBeenCalledWith(20, 25, 100, 50);
  });

  it('falls back to measureInWindow on native', () => {
    const apply = vi.fn<(left: number, top: number, width: number, height: number) => void>();
    const node = {
      measureInWindow: (onMeasure: (x: number, y: number, w: number, h: number) => void) => {
        onMeasure(5, 5, 80, 40);
      },
    };
    readPointerGeometry(node, 15, 25, apply);
    expect(apply).toHaveBeenCalledWith(10, 20, 80, 40);
  });

  it('does nothing without a node', () => {
    const apply = vi.fn<(left: number, top: number, width: number, height: number) => void>();
    readPointerGeometry(null, 1, 2, apply);
    expect(apply).not.toHaveBeenCalled();
  });
});

describe(ratioAlongSpan, () => {
  it('returns null for a collapsed span', () => {
    expect(ratioAlongSpan(5, 0, false)).toBeNull();
  });

  it('clamps to the span and normalizes', () => {
    expect(ratioAlongSpan(50, 200, false)).toBe(0.25);
    expect(ratioAlongSpan(-10, 200, false)).toBe(0);
    expect(ratioAlongSpan(500, 200, false)).toBe(1);
  });

  it('wraps the full span back to zero', () => {
    expect(ratioAlongSpan(200, 200, true)).toBe(0);
    expect(ratioAlongSpan(50, 200, true)).toBe(0.25);
  });
});

describe(nextRatioForKey, () => {
  it('steps by 1/max, or 10/max with Shift', () => {
    expect(nextRatioForKey('ArrowRight', false, 0.5, 100, false)).toBeCloseTo(0.51);
    expect(nextRatioForKey('ArrowDown', true, 0.5, 100, false)).toBeCloseTo(0.6);
    expect(nextRatioForKey('ArrowLeft', false, 0.5, 100, false)).toBeCloseTo(0.49);
    expect(nextRatioForKey('ArrowUp', true, 0.5, 100, false)).toBeCloseTo(0.4);
  });

  it('clamps non-wrapping rails and wraps hue-style rails', () => {
    expect(nextRatioForKey('ArrowRight', true, 0.95, 100, false)).toBe(1);
    expect(nextRatioForKey('ArrowLeft', true, 0.05, 100, false)).toBe(0);
    expect(nextRatioForKey('ArrowLeft', false, 0, 360, true)).toBeCloseTo(1 - 1 / 360);
  });

  it('jumps to the ends; End on a wrapping rail is 0', () => {
    expect(nextRatioForKey('Home', false, 0.5, 100, false)).toBe(0);
    expect(nextRatioForKey('End', false, 0.5, 100, false)).toBe(1);
    expect(nextRatioForKey('End', false, 0.5, 360, true)).toBe(0);
  });

  it('ignores other keys', () => {
    expect(nextRatioForKey('a', false, 0.5, 100, false)).toBeNull();
  });
});

describe(presetTargetIndex, () => {
  it('moves by one, by a row, and to the ends', () => {
    expect(presetTargetIndex('ArrowRight', 3, 4, 10)).toBe(4);
    expect(presetTargetIndex('ArrowLeft', 3, 4, 10)).toBe(2);
    expect(presetTargetIndex('ArrowDown', 3, 4, 10)).toBe(7);
    expect(presetTargetIndex('ArrowUp', 3, 4, 10)).toBe(-1);
    expect(presetTargetIndex('Home', 3, 4, 10)).toBe(0);
    expect(presetTargetIndex('End', 3, 4, 10)).toBe(9);
  });

  it('ignores other keys', () => {
    expect(presetTargetIndex('Enter', 3, 4, 10)).toBeNull();
  });
});
