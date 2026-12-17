import { describe, expect, it } from 'vitest';

import { resumesPointerMode } from './pointer-mode';

describe(resumesPointerMode, () => {
  const last = { x: 10, y: 10 };

  it('resumes on a real move after the grace period', () => {
    expect(resumesPointerMode(last, { x: 11, y: 10 }, 300, 200)).toBe(true);
    expect(resumesPointerMode(last, { x: 10, y: 12 }, 200, 200)).toBe(true);
  });

  it('stays in keyboard mode while the cursor is still', () => {
    expect(resumesPointerMode(last, { x: 10, y: 10 }, 300, 200)).toBe(false);
  });

  it('stays in keyboard mode right after a key step', () => {
    expect(resumesPointerMode(last, { x: 50, y: 50 }, 100, 200)).toBe(false);
  });

  it('stays in keyboard mode when no pointer position was pinned', () => {
    expect(resumesPointerMode(null, { x: 50, y: 50 }, 300, 200)).toBe(false);
  });
});
