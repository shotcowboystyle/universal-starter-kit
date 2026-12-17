import { describe, expect, it, vi } from 'vitest';

import { focusOrOpenResults } from './search-activation';

const handle = (focused: boolean | null) => ({
  ...(focused === null ? undefined : { isFocused: () => focused }),
  focus: vi.fn<() => void>(),
});

describe(focusOrOpenResults, () => {
  it('opens the results when the input is already focused', () => {
    const input = handle(true);
    const open = vi.fn<() => void>();
    focusOrOpenResults(input, true, open);
    expect(open).toHaveBeenCalledOnce();
    expect(input.focus).not.toHaveBeenCalled();
  });

  it('focuses an unfocused input only when asked, without opening the results', () => {
    const open = vi.fn<() => void>();
    const asked = handle(false);
    focusOrOpenResults(asked, true, open);
    const passive = handle(false);
    focusOrOpenResults(passive, false, open);
    expect(asked.focus).toHaveBeenCalledOnce();
    expect(passive.focus).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('treats a handle without isFocused (web) as unfocused, and a missing input as nothing to do', () => {
    const web = handle(null);
    const open = vi.fn<() => void>();
    focusOrOpenResults(web, true, open);
    focusOrOpenResults(null, true, open);
    expect(web.focus).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
  });
});
