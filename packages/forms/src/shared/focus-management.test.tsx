import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { trapSheetFocus, useReturnFocusOnClose, useSheetModalFocus } from './focus-management';

const dropFocus = (el: HTMLElement) => {
  // oxlint-disable-next-line github/no-blur -- blur() is the only way to simulate focus dropping to <body>, which is the case under test
  el.blur();
};

describe.each(['floating', 'sheet'] as const)('%s close focus', (mode) => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  const setup = () => {
    vi.useFakeTimers();
    const trigger = document.createElement('button');
    const frame = document.createElement('div');
    const item = document.createElement('button');
    const outside = document.createElement('input');
    frame.append(item);
    document.body.append(trigger, frame, outside);
    trigger.focus();
    const skipReturnFocusRef = { current: false };
    const frameRef = { current: frame };
    const hook = renderHook(
      ({ open }) => {
        if (mode === 'sheet') {
          useSheetModalFocus(open, frameRef, skipReturnFocusRef);
        } else {
          useReturnFocusOnClose(open, skipReturnFocusRef);
        }
      },
      { initialProps: { open: true } },
    );
    return { ...hook, trigger, item, outside, skipReturnFocusRef };
  };

  it('restores dropped focus after the close animation', async () => {
    const h = setup();
    dropFocus(h.trigger);
    h.rerender({ open: false });
    await act(async () => await vi.advanceTimersByTimeAsync(400));
    expect(document.activeElement).toBe(h.trigger);
  });

  it('honors suppression set after close, before the delayed restore', async () => {
    const h = setup();
    dropFocus(h.trigger);
    h.rerender({ open: false });
    h.skipReturnFocusRef.current = true;
    await act(async () => await vi.advanceTimersByTimeAsync(400));
    expect(document.activeElement).toBe(document.body);
  });

  it('keeps focus deliberately moved outside', async () => {
    const h = setup();
    h.outside.focus();
    h.rerender({ open: false });
    await act(async () => await vi.advanceTimersByTimeAsync(400));
    expect(document.activeElement).toBe(h.outside);
  });

  it('does not restore a previous close after reopening', async () => {
    const h = setup();
    dropFocus(h.trigger);
    h.rerender({ open: false });
    h.rerender({ open: true });
    await act(async () => await vi.advanceTimersByTimeAsync(400));
    expect(document.activeElement).not.toBe(h.trigger);
  });
});

const visible = (el: HTMLElement) => {
  Object.defineProperty(el, 'offsetWidth', { configurable: true, value: 10 });
  return el;
};

const setupTrapFrame = (buttons = 2) => {
  const frame = document.createElement('div');
  frame.tabIndex = -1;
  const items = Array.from({ length: buttons }, () => visible(document.createElement('button')));
  frame.append(...items);
  document.body.append(frame);
  const detach = trapSheetFocus(frame);
  const tab = (shiftKey = false) => {
    const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
    frame.dispatchEvent(event);
    return event;
  };
  return { frame, items, detach, tab };
};

describe(trapSheetFocus, () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('wraps Tab from the last control to the first', () => {
    const { items, tab, detach } = setupTrapFrame();
    items[1].focus();
    expect(tab().defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(items[0]);
    detach();
  });

  it('wraps Shift+Tab from the first control, or the frame itself, to the last', () => {
    const { frame, items, tab, detach } = setupTrapFrame();
    items[0].focus();
    expect(tab(true).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(items[1]);
    frame.focus();
    tab(true);
    expect(document.activeElement).toBe(items[1]);
    detach();
  });

  it('lets Tab move naturally between inner controls', () => {
    const { items, tab, detach } = setupTrapFrame(3);
    items[1].focus();
    expect(tab().defaultPrevented).toBe(false);
    expect(tab(true).defaultPrevented).toBe(false);
    detach();
  });

  it('swallows Tab when nothing inside is visible, and ignores other keys', () => {
    const { frame, tab, detach } = setupTrapFrame(0);
    expect(tab().defaultPrevented).toBe(true);
    const other = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
    frame.dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
    detach();
  });

  it('stops trapping once detached', () => {
    const { items, tab, detach } = setupTrapFrame();
    items[1].focus();
    detach();
    expect(tab().defaultPrevented).toBe(false);
  });
});
