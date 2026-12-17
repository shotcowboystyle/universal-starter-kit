import { describe, expect, it } from 'vitest';

import { emptyToNull, isNonEmpty } from '@/lib/text';

describe(isNonEmpty, () => {
  it('accepts any non-empty string', () => {
    expect(isNonEmpty('a')).toBe(true);
    expect(isNonEmpty(' ')).toBe(true);
  });

  it.each([undefined, null, ''])('rejects %j', (value) => {
    expect(isNonEmpty(value)).toBe(false);
  });
});

describe(emptyToNull, () => {
  it('turns an empty string into null and keeps anything else', () => {
    expect(emptyToNull('')).toBeNull();
    expect(emptyToNull('text')).toBe('text');
  });
});
