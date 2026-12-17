// @vitest-environment jsdom

import { renderWithProviders } from '@repo/test-utils';
import { act, cleanup, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useFocusManagement, useOTPFocusManagement, useSearchableDropdownFocus } from './use-focus-management';

const TrapHost = () => {
  const { containerRef } = useFocusManagement({ trapFocus: true, restoreFocus: false });
  return (
    <section
      ref={containerRef}
      data-testid="trap">
      <button type="button">one</button>
      <button
        type="button"
        data-focus-skip="">
        skipped
      </button>
      <button type="button">two</button>
      <button type="button">three</button>
    </section>
  );
};

const labelOf = () => document.activeElement?.textContent;

const press = (container: HTMLElement, key: string, shiftKey = false) => {
  act(() => {
    fireEvent.keyDown(container, { key, shiftKey });
  });
};

const focusOn = (element: HTMLElement) => {
  act(() => {
    element.focus();
  });
};

const setupTrap = () => {
  const { getByTestId, getByText } = renderWithProviders(<TrapHost />);
  return { container: getByTestId('trap'), getByText };
};

describe('useFocusManagement focus trap', () => {
  afterEach(cleanup);

  it('cycles forward with Tab and ArrowDown, skipping data-focus-skip, and wraps', () => {
    const { container, getByText } = setupTrap();
    focusOn(getByText('one'));
    press(container, 'Tab');
    expect(labelOf()).toBe('two');
    press(container, 'ArrowDown');
    expect(labelOf()).toBe('three');
    press(container, 'Tab');
    expect(labelOf()).toBe('one');
  });

  it('cycles backward with Shift+Tab and ArrowUp, and wraps', () => {
    const { container, getByText } = setupTrap();
    focusOn(getByText('two'));
    press(container, 'Tab', true);
    expect(labelOf()).toBe('one');
    press(container, 'ArrowUp');
    expect(labelOf()).toBe('three');
  });

  it('jumps to the ends with Home and End', () => {
    const { container, getByText } = setupTrap();
    focusOn(getByText('two'));
    press(container, 'Home');
    expect(labelOf()).toBe('one');
    press(container, 'End');
    expect(labelOf()).toBe('three');
  });

  it('ignores other keys', () => {
    const { container, getByText } = setupTrap();
    focusOn(getByText('two'));
    const event = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
    container.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(labelOf()).toBe('two');
  });
});

const setupOtp = (length = 4) => {
  const { result } = renderHook(() => useOTPFocusManagement(length));
  const inputs = Array.from({ length }, () => document.createElement('input'));
  for (const [index, input] of inputs.entries()) {
    result.current.setInputRef(index, input);
  }
  const spies = inputs.map((input) => vi.spyOn(input, 'focus'));
  const pressSlot = (index: number, keyName: string, value: string) => {
    act(() => {
      result.current.handleKeyPress(index, keyName, value);
    });
  };
  return { result, spies, pressSlot };
};

describe(useOTPFocusManagement, () => {
  afterEach(cleanup);

  it('moves back on Backspace from an empty slot, not from a filled one or the first', () => {
    const { spies, pressSlot } = setupOtp();
    pressSlot(2, 'Backspace', '1');
    pressSlot(0, 'Backspace', '');
    expect(spies.every((spy) => spy.mock.calls.length === 0)).toBe(true);
    pressSlot(2, 'Backspace', '');
    expect(spies[1]).toHaveBeenCalledOnce();
  });

  it('moves along on arrow keys within bounds', () => {
    const { spies, pressSlot } = setupOtp();
    pressSlot(1, 'ArrowLeft', '1');
    expect(spies[0]).toHaveBeenCalledOnce();
    pressSlot(0, 'ArrowLeft', '1');
    pressSlot(1, 'ArrowRight', '1');
    expect(spies[2]).toHaveBeenCalledOnce();
    pressSlot(3, 'ArrowRight', '1');
    expect(spies[3]).not.toHaveBeenCalled();
  });

  it('advances after a typed digit only', () => {
    const { result, spies, pressSlot } = setupOtp();
    pressSlot(0, 'a', 'a');
    pressSlot(0, '1', '');
    expect(spies.every((spy) => spy.mock.calls.length === 0)).toBe(true);
    pressSlot(0, '1', '1');
    expect(spies[1]).toHaveBeenCalledOnce();
    expect(result.current.focusedIndex).toBe(1);
    pressSlot(3, '1', '1');
    expect(spies[3]).not.toHaveBeenCalled();
  });
});

const keyEvent = (name: string) => new KeyboardEvent('keydown', { key: name, cancelable: true });

const setupDropdown = (isOpen = true, items = ['a', 'b', 'c']) => {
  const onSelect = vi.fn<(item: string) => void>();
  const hook = renderHook((props: { open: boolean }) => useSearchableDropdownFocus(props.open, items, onSelect), {
    initialProps: { open: isOpen },
  });
  const send = (name: string) => {
    const event = keyEvent(name);
    act(() => {
      hook.result.current.handleKeyDown(event);
    });
    return event;
  };
  return { hook, send, onSelect };
};

describe(useSearchableDropdownFocus, () => {
  it('walks the highlight with wrap-around', () => {
    const { hook, send } = setupDropdown();
    send('ArrowDown');
    expect(hook.result.current.highlightedIndex).toBe(0);
    send('ArrowUp');
    expect(hook.result.current.highlightedIndex).toBe(2);
    send('ArrowDown');
    expect(hook.result.current.highlightedIndex).toBe(0);
  });

  it('selects the highlighted item on Enter, and nothing when none is highlighted', () => {
    const { send, onSelect } = setupDropdown();
    send('Enter');
    expect(onSelect).not.toHaveBeenCalled();
    send('ArrowDown');
    send('Enter');
    expect(onSelect).toHaveBeenCalledWith('a');
  });

  it('clears the highlight on Escape and prevents default for handled keys only', () => {
    const { hook, send } = setupDropdown();
    send('ArrowDown');
    expect(send('Escape').defaultPrevented).toBe(true);
    expect(hook.result.current.highlightedIndex).toBe(-1);
    expect(send('x').defaultPrevented).toBe(false);
  });

  it('ignores keys while closed or without items', () => {
    const closed = setupDropdown(false);
    expect(closed.send('ArrowDown').defaultPrevented).toBe(false);
    const empty = setupDropdown(true, []);
    expect(empty.send('ArrowDown').defaultPrevented).toBe(false);
  });
});
