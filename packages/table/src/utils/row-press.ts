import type { KeyboardEvent } from 'react';
import { isWeb } from 'tamagui';

/**
 * Row-press inner-control isolation (the stopPropagation contract's
 * defensive arm).
 *
 * When `onRowPress` makes the whole row a pressable unit, interactive
 * elements INSIDE cells (selection checkboxes, like buttons, links,
 * editors) must keep working without also firing the row press. Inner
 * controls that call `stopPropagation()` never reach the row handler;
 * this walk catches the rest — anything between the event target and the
 * row that declares interactivity (native controls, ARIA control roles,
 * its own tab stop, or an expand/collapse toggle).
 */

const INTERACTIVE_SELECTOR = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'label',
  '[contenteditable="true"]',
  '[role="button"]',
  '[role="checkbox"]',
  '[role="combobox"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="radio"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="switch"]',
  '[role="textbox"]',
  // Expand/collapse toggles (the row-expansion caret) predate a role — the
  // expanded-state attribute is their detectable interactivity signal.
  '[aria-expanded]',
  // A cell editor's floating panel is portaled out of the row (MPO-335), and
  // React still bubbles its presses to the row: all of it is inner control.
  '[data-fp-portal]',
].join(', ');

/**
 * True when `target` is (or sits inside) an interactive element between
 * itself and `boundary` (exclusive). Web-only — native nested pressables
 * already claim the gesture responder, so a child press never bubbles to
 * the row there.
 */
const isInteractiveInnerTarget = (target: EventTarget | null, boundary: EventTarget | null): boolean => {
  if (typeof Element === 'undefined') {
    return false;
  }
  if (!(target instanceof Element)) {
    return false;
  }
  const boundaryEl = boundary instanceof Element ? boundary : null;
  let node: Element | null = target;
  while (node && node !== boundaryEl) {
    if (node.matches(INTERACTIVE_SELECTOR)) {
      return true;
    }
    const tabIndex = node.getAttribute('tabindex');
    // A tab stop of its own (0 or positive) marks a focusable control; the
    // row's roving -1/0 tabindex lives on the boundary, not inside it.
    if (tabIndex != null && Number(tabIndex) >= 0) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
};

export const ROW_PRESS_SELECTOR = '[data-row-press="true"]';

/** The subset of a press event (RN GestureResponderEvent or web mouse event) the row handler reads. */
export interface RowPressEvent {
  defaultPrevented?: boolean;
  target?: unknown;
  nativeEvent?: { target?: unknown };
}

/**
 * True when a row press must NOT activate the row: the event was already
 * handled, or (web) it began on an inner interactive control.
 */
export const shouldIgnoreRowPress = (event: RowPressEvent | undefined): boolean => {
  if (event?.defaultPrevented === true) {
    return true;
  }
  const targetEl = event?.target ?? event?.nativeEvent?.target;
  if (isWeb && typeof Element !== 'undefined' && targetEl instanceof Element) {
    return isInteractiveInnerTarget(targetEl, targetEl.closest(ROW_PRESS_SELECTOR));
  }
  return false;
};

const nextRowIndex = (key: string, currentIdx: number, count: number): number => {
  if (key === 'Home') {
    return 0;
  }
  if (key === 'End') {
    return count - 1;
  }
  return Math.min(Math.max(currentIdx + (key === 'ArrowDown' ? 1 : -1), 0), count - 1);
};

/** Roving focus: move focus from `rowEl` to the row `key` (ArrowUp/ArrowDown/Home/End) points at. */
const focusSiblingPressRow = (rowEl: HTMLElement, key: string): void => {
  const scope = rowEl.closest('[data-row-press-scope="true"]') ?? rowEl.ownerDocument;
  const pressRows = [...scope.querySelectorAll<HTMLElement>(ROW_PRESS_SELECTOR)];
  const currentIdx = pressRows.indexOf(rowEl);
  if (currentIdx === -1) {
    return;
  }
  pressRows[nextRowIndex(key, currentIdx, pressRows.length)]?.focus();
};

/**
 * Keyboard contract of a pressable row (LC-50): Enter AND Space each
 * synthesize exactly one `activate` (repeat + defaultPrevented guarded);
 * arrows/Home/End rove focus within the row set. Keys on focused inner
 * controls belong to those controls.
 */
export const handleRowPressKeyDown = (e: KeyboardEvent, activate: () => void): void => {
  if (e.defaultPrevented || e.target !== e.currentTarget) {
    return;
  }
  const { key } = e;
  if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
    // preventDefault stops Space page-scroll; stopPropagation keeps the
    // container-level keyboard nav (Excel mode) from double-activating the
    // same physical key.
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) {
      activate();
    }
    return;
  }
  if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget instanceof HTMLElement) {
      focusSiblingPressRow(e.currentTarget, key);
    }
  }
};
