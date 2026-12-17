/**
 * LC-71 RING-ANATOMY for table rows and cells.
 *
 * Two channels, never shared: selected = fill; keyboard focus = one inset
 * ring on the perceived control (the row when the row is the tab stop, the
 * cell when Excel-mode keyboard nav is on the cell).
 */

import { tablePressFill, tableZebraFill } from '@repo/table-primitives';
import { keyboardFocusRingProps } from '@repo/theme';

const isZebraRow = (zebraOn = false, index = 0) => zebraOn && index % 2 === 1;

const restFill = (selected: boolean, zebra: boolean) => {
  if (selected) {
    return '$color4';
  }
  return zebra ? tableZebraFill('$color1') : '$color1';
};

const stateFlag = (on: boolean) => (on ? 'true' : 'false');

const focusRingProps = (focused: boolean) => (focused ? keyboardFocusRingProps : {});

export const tableRowStateProps = (opts: {
  selected?: boolean;
  keyboardFocused?: boolean;
  zebraOn?: boolean;
  index?: number;
  pressable?: boolean;
}) => {
  const selected = Boolean(opts.selected);
  const keyboardFocused = Boolean(opts.keyboardFocused);
  const rest = restFill(selected, isZebraRow(opts.zebraOn, opts.index));
  const hover = selected ? tablePressFill(rest) : '$color3';
  return {
    backgroundColor: rest,
    hoverStyle: { backgroundColor: hover },
    // A pointer press is hovered too, so the press steps off the hover fill.
    // oxlint-disable-next-line anti-slop/no-conditional-empty-object-spread -- an inactive state must leave the style key absent so Tamagui defaults apply
    ...(opts.pressable ? { pressStyle: { backgroundColor: tablePressFill(hover) } } : {}),
    ...focusRingProps(keyboardFocused),
    'aria-selected': selected || undefined,
    'data-row-selected': stateFlag(selected),
    'data-row-keyboard-focus': stateFlag(keyboardFocused),
  };
};

export const tableCellKeyboardProps = (focused: boolean) => ({
  ...focusRingProps(focused),
  'data-cell-keyboard-focus': stateFlag(focused),
});
