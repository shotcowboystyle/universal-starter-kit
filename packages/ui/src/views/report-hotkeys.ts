import { useHotkey } from '@tanstack/react-hotkeys';
import type { Dispatch, RefObject, SetStateAction } from 'react';

import { focusItemAt, groupKeyToToggle } from './report-data';
import type { FocusItem, ReportRow } from './report-data';

const scrollToFocusItem = (tableId: string, index: number) => {
  document.querySelector(`[id="${tableId}-item-${index}"]`)?.scrollIntoView({ block: 'nearest' });
};

interface ReportHotkeysOptions {
  target: RefObject<HTMLElement | null>;
  tableId: string;
  focusItems: FocusItem[];
  effectiveFocused: number;
  collapsedGroups: Set<string>;
  setFocusedIndex: Dispatch<SetStateAction<number>>;
  toggleGroup: (groupKey: string) => void;
  onRowPress: ((row: ReportRow, index: number) => void) | undefined;
}

/** Grid keyboard: arrows/Home/End move focus, Enter presses the row or toggles the group, Left/Right collapse/expand it. */
export const useReportHotkeys = ({
  target,
  tableId,
  focusItems,
  effectiveFocused,
  collapsedGroups,
  setFocusedIndex,
  toggleGroup,
  onRowPress,
}: ReportHotkeysOptions) => {
  const hotkeyOpts = { target };
  const focused = focusItemAt(focusItems, effectiveFocused);

  useHotkey(
    'ArrowDown',
    () => {
      setFocusedIndex((prev) => {
        const next = prev < 0 ? 0 : Math.min(prev + 1, focusItems.length - 1);
        scrollToFocusItem(tableId, next);
        return next;
      });
    },
    hotkeyOpts,
  );
  useHotkey(
    'ArrowUp',
    () => {
      setFocusedIndex((prev) => {
        const next = prev < 0 ? focusItems.length - 1 : Math.max(prev - 1, 0);
        scrollToFocusItem(tableId, next);
        return next;
      });
    },
    hotkeyOpts,
  );
  useHotkey(
    'Home',
    () => {
      if (focusItems.length > 0) {
        setFocusedIndex(0);
        scrollToFocusItem(tableId, 0);
      }
    },
    hotkeyOpts,
  );
  useHotkey(
    'End',
    () => {
      if (focusItems.length > 0) {
        const last = focusItems.length - 1;
        setFocusedIndex(last);
        scrollToFocusItem(tableId, last);
      }
    },
    hotkeyOpts,
  );
  useHotkey(
    'Enter',
    () => {
      if (focused === undefined) {
        return;
      }
      if (focused.type === 'group') {
        toggleGroup(focused.key);
      } else {
        onRowPress?.(focused.row, focused.index);
      }
    },
    hotkeyOpts,
  );
  useHotkey(
    'ArrowLeft',
    () => {
      const key = groupKeyToToggle(focused, collapsedGroups, false);
      if (key !== undefined) {
        toggleGroup(key);
      }
    },
    hotkeyOpts,
  );
  useHotkey(
    'ArrowRight',
    () => {
      const key = groupKeyToToggle(focused, collapsedGroups, true);
      if (key !== undefined) {
        toggleGroup(key);
      }
    },
    hotkeyOpts,
  );
};
