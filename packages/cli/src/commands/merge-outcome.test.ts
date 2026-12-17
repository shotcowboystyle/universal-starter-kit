import { describe, expect, it } from 'vitest';

import { isNoopMerge } from './merge-outcome';

describe(isNoopMerge, () => {
  it.each([
    { changed: false, conflicts: [], noop: true },
    { changed: true, conflicts: [], noop: false },
    { changed: false, conflicts: ['a.txt'], noop: false },
    { changed: true, conflicts: ['a.txt'], noop: false },
  ])('changed=$changed conflicts=$conflicts -> $noop', ({ noop, ...outcome }) => {
    expect(isNoopMerge(outcome)).toBe(noop);
  });
});
