import { describe, expect, it, vi } from 'vitest';

import { dispatchTriggerKey, triggerKeyAction } from './trigger-keys';

describe(triggerKeyAction, () => {
  it('opens on Enter, Space (key or code) and ArrowDown', () => {
    expect(triggerKeyAction('Enter', undefined, false)).toBe('open');
    expect(triggerKeyAction(' ', undefined, false)).toBe('open');
    expect(triggerKeyAction('ArrowDown', undefined, false)).toBe('open');
    expect(triggerKeyAction('Unidentified', 'Space', false)).toBe('open');
  });

  it('resets on Backspace / Delete only when there is a value', () => {
    expect(triggerKeyAction('Backspace', undefined, true)).toBe('reset');
    expect(triggerKeyAction('Delete', undefined, true)).toBe('reset');
    expect(triggerKeyAction('Backspace', undefined, false)).toBeNull();
  });

  it('ignores other keys', () => {
    expect(triggerKeyAction('a', undefined, true)).toBeNull();
    expect(triggerKeyAction(undefined, undefined, true)).toBeNull();
  });
});

describe(dispatchTriggerKey, () => {
  it('prevents default and runs the matching handler', () => {
    const open = vi.fn<() => void>();
    const reset = vi.fn<() => void>();
    const preventDefault = vi.fn<() => void>();
    dispatchTriggerKey({ key: 'Enter', preventDefault }, true, { open, reset });
    dispatchTriggerKey({ key: 'Delete', preventDefault }, true, { open, reset });
    expect(open).toHaveBeenCalledOnce();
    expect(reset).toHaveBeenCalledOnce();
    expect(preventDefault).toHaveBeenCalledTimes(2);
  });

  it('does nothing for unrelated keys', () => {
    const open = vi.fn<() => void>();
    const reset = vi.fn<() => void>();
    const preventDefault = vi.fn<() => void>();
    dispatchTriggerKey({ key: 'Tab', preventDefault }, true, { open, reset });
    expect(open).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
  });
});
