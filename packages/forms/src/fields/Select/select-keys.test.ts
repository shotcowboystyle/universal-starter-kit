import { describe, expect, it, vi } from 'vitest';

import { closesAfterActivate, listKeyAction, nextListIndex, runItemKey, stepIndex } from './select-keys';

describe(stepIndex, () => {
  it('wraps in both directions', () => {
    expect(stepIndex(0, true, 3)).toBe(1);
    expect(stepIndex(2, true, 3)).toBe(0);
    expect(stepIndex(1, false, 3)).toBe(0);
    expect(stepIndex(0, false, 3)).toBe(2);
  });
});

describe(listKeyAction, () => {
  it('maps arrows and vim keys to movement, Enter/Space to activate, others to null', () => {
    expect(listKeyAction({ key: 'ArrowDown', code: '' })).toBe('down');
    expect(listKeyAction({ key: 'j', code: '' })).toBe('down');
    expect(listKeyAction({ key: 'ArrowUp', code: '' })).toBe('up');
    expect(listKeyAction({ key: 'k', code: '' })).toBe('up');
    expect(listKeyAction({ key: 'Enter', code: 'Enter' })).toBe('activate');
    expect(listKeyAction({ key: ' ', code: 'Space' })).toBe('activate');
    expect(listKeyAction({ key: 'a', code: 'KeyA' })).toBeNull();
  });
});

describe(closesAfterActivate, () => {
  it('closes on Enter always and on Space only for single-select', () => {
    expect(closesAfterActivate({ key: 'Enter', code: 'Enter' }, true)).toBe(true);
    expect(closesAfterActivate({ key: ' ', code: 'Space' }, true)).toBe(false);
    expect(closesAfterActivate({ key: ' ', code: 'Space' }, false)).toBe(true);
  });
});

describe(nextListIndex, () => {
  it('enters at the near edge from nothing and otherwise steps with wrap', () => {
    expect(nextListIndex(null, true, 4)).toBe(0);
    expect(nextListIndex(null, false, 4)).toBe(3);
    expect(nextListIndex(3, true, 4)).toBe(0);
    expect(nextListIndex(0, false, 4)).toBe(3);
  });
});

const press = (key: string, code = '', index = 1, count = 3, multiple = false) => {
  const event = { key, code, preventDefault: vi.fn<() => void>(), stopPropagation: vi.fn<() => void>() };
  const actions = {
    select: vi.fn<() => void>(),
    close: vi.fn<() => void>(),
    markKeyboard: vi.fn<() => void>(),
    move: vi.fn<(to: number) => void>(),
  };
  runItemKey(event, { index, count, multiple }, actions);
  return { event, actions };
};

describe(runItemKey, () => {
  it('ignores keys the list does not use', () => {
    const { event, actions } = press('a');
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(actions.select).not.toHaveBeenCalled();
    expect(actions.markKeyboard).not.toHaveBeenCalled();
  });

  it('picks the row and closes on Enter, closing on Space only for single-select', () => {
    const enter = press('Enter', 'Enter', 1, 3, true);
    expect(enter.actions.select).toHaveBeenCalledOnce();
    expect(enter.actions.close).toHaveBeenCalledOnce();
    expect(enter.event.preventDefault).toHaveBeenCalledOnce();
    expect(enter.event.stopPropagation).toHaveBeenCalledOnce();
    const multiSpace = press(' ', 'Space', 1, 3, true);
    expect(multiSpace.actions.select).toHaveBeenCalledOnce();
    expect(multiSpace.actions.close).not.toHaveBeenCalled();
    expect(press(' ', 'Space').actions.close).toHaveBeenCalledOnce();
  });

  it('moves the highlight with wrap on arrows and j/k', () => {
    expect(press('ArrowDown', '', 2, 3).actions.move).toHaveBeenCalledWith(0);
    expect(press('k', '', 0, 3).actions.move).toHaveBeenCalledWith(2);
    expect(press('j', '', 0, 3).actions.markKeyboard).toHaveBeenCalledOnce();
  });

  it('marks keyboard use but moves nowhere in an empty list', () => {
    const { actions } = press('ArrowDown', '', 0, 0);
    expect(actions.markKeyboard).toHaveBeenCalledOnce();
    expect(actions.move).not.toHaveBeenCalled();
  });
});
