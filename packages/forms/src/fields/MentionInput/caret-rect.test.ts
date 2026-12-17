import { describe, expect, it, vi } from 'vitest';

import { findTextArea } from './caret-rect';

describe(findTextArea, () => {
  it('returns the node itself, a wrapper-exposed node, or a nested one', () => {
    const area = document.createElement('textarea');
    expect(findTextArea(area)).toBe(area);
    expect(findTextArea({ textarea: area })).toBe(area);
    expect(findTextArea({ _textarea: area })).toBe(area);
    const host = document.createElement('div');
    host.append(area);
    expect(findTextArea(host)).toBe(area);
  });

  it('is null without a handle or without a textarea', () => {
    expect(findTextArea(null)).toBeNull();
    expect(findTextArea(document.createElement('div'))).toBeNull();
    expect(findTextArea({ focus: vi.fn<() => void>() })).toBeNull();
  });
});
