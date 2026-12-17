import { describe, expect, it } from 'vitest';

import { toggleValue } from './select-values';

describe(toggleValue, () => {
  it('appends a missing value and removes a present one without mutating the input', () => {
    const current = ['a', 'b'];
    expect(toggleValue(current, 'c')).toStrictEqual(['a', 'b', 'c']);
    expect(toggleValue(current, 'a')).toStrictEqual(['b']);
    expect(current).toStrictEqual(['a', 'b']);
  });
});
