import { describe, expect, it } from 'vitest';

import { classifyPick } from './pick-outcome';

const file = { name: 'a.png', size: 1, type: 'image/png', uri: 'file:///a.png', lastModified: 0 };

describe(classifyPick, () => {
  it('reports a missing picker and a refused permission, whatever else is set', () => {
    expect(classifyPick({ files: [], unavailable: true })).toBe('unavailable');
    expect(classifyPick({ files: [file], unavailable: true, denied: true })).toBe('unavailable');
    expect(classifyPick({ files: [], denied: true })).toBe('denied');
  });

  it('ignores a dismissed picker and an empty result', () => {
    expect(classifyPick({ files: [file], canceled: true })).toBe('ignored');
    expect(classifyPick({ files: [] })).toBe('ignored');
  });

  it('passes picked files through', () => {
    expect(classifyPick({ files: [file] })).toBe('files');
  });
});
