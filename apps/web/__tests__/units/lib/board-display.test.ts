import { describe, expect, it } from 'vitest';

import { isBlank, ownerName, projectTitles } from '@/lib/board-display';
import type { Board } from '@/types/db-interface';

describe(ownerName, () => {
  it('shows an owner id as is, a populated owner by name, and Unknown without a name', () => {
    expect(ownerName('user-1')).toBe('user-1');
    expect(ownerName({ name: 'Ada' } as Board['owner'])).toBe('Ada');
    expect(ownerName({ name: '' } as Board['owner'])).toBe('Unknown');
  });
});

describe(projectTitles, () => {
  it('joins project titles, or shows 0 for none', () => {
    expect(projectTitles([{ title: 'A' }, { title: 'B' }] as Board['projects'])).toBe('A / B');
    expect(projectTitles([])).toBe('0');
  });
});

describe(isBlank, () => {
  it('is true for undefined and the empty string only', () => {
    expect(isBlank(undefined)).toBe(true);
    expect(isBlank('')).toBe(true);
    expect(isBlank('x')).toBe(false);
  });
});
