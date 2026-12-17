import { describe, expect, it } from 'vitest';

import { arrowKeyDelta } from './grid-keys';

describe(arrowKeyDelta, () => {
  it('moves a day sideways and a week vertically', () => {
    expect(arrowKeyDelta('ArrowLeft')).toBe(-1);
    expect(arrowKeyDelta('ArrowRight')).toBe(1);
    expect(arrowKeyDelta('ArrowUp')).toBe(-7);
    expect(arrowKeyDelta('ArrowDown')).toBe(7);
  });

  it('ignores other keys and a missing key', () => {
    expect(arrowKeyDelta('Enter')).toBe(0);
    expect(arrowKeyDelta()).toBe(0);
  });
});
