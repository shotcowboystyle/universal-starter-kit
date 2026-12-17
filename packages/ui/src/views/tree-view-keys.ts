import { useHotkey } from '@tanstack/react-hotkeys';
import { useCallback, useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';

import { elementAt, hotkeyOr } from './guards';
import type { TreeMoveDirection } from './tree-view-dnd';
import {
  advanceTypeahead,
  collapseAction,
  expandAction,
  isTypeaheadKey,
  nextFocusIndex,
  prevFocusIndex,
  toggleAction,
  typeaheadIndex,
} from './tree-view-model';
import type { Typeahead } from './tree-view-model';
import type { TreeFocus } from './tree-view-state';
import type { FlatNode, TreeNode, TreeViewHotkeys } from './tree-view-types';

/** The drag controls the keyboard layer needs: Space / Enter / Escape double as lift, drop and cancel. */
export interface KeyboardDragControls {
  canReorder: boolean;
  isDragging: () => boolean;
  isKeyboardDragging: () => boolean;
  moveKeyboardDrag: (direction: TreeMoveDirection) => boolean;
  liftFocusedNode: () => boolean;
  endDrag: (commit: boolean) => void;
}

interface KeysOptions<T> {
  overrides: TreeViewHotkeys | undefined;
  containerRef: RefObject<HTMLElement | null>;
  flatNodes: FlatNode<T>[];
  focus: TreeFocus<T>;
  drag: KeyboardDragControls;
  toggleNode: (node: TreeNode<T>) => void;
  onNodeSelect: ((node: TreeNode<T>) => void) | undefined;
}

/** Reads and consumes a typeahead key, returning the query it extends. */
const consumeTypeaheadKey = (e: ReactKeyboardEvent, state: Typeahead): string => {
  e.preventDefault?.();
  return advanceTypeahead(state, e.key, Date.now());
};

/** The row a printable key jumps to, or -1 when the key is not typeahead (or a drag is live). */
const typeaheadFor = <T>(
  e: ReactKeyboardEvent,
  rows: FlatNode<T>[],
  focusedIndex: number,
  state: Typeahead,
  dragging: boolean,
): number => {
  if (dragging || !isTypeaheadKey(e.key, e) || rows.length === 0) {
    return -1;
  }
  return typeaheadIndex(rows, focusedIndex, consumeTypeaheadKey(e, state));
};

/**
 * WAI-ARIA tree keyboard: arrows move (or move the lifted node), Right
 * expands then enters, Left collapses then climbs, Home/End, Space toggles or
 * lifts, Enter selects or drops, Escape cancels, printable keys jump by label.
 */
export const useTreeKeys = <T>({
  overrides,
  containerRef,
  flatNodes,
  focus,
  drag,
  toggleNode,
  onNodeSelect,
}: KeysOptions<T>) => {
  const { focusedIndex, focusRow, stepFocus, applyArrowAction } = focus;
  const { isDragging, isKeyboardDragging, moveKeyboardDrag, liftFocusedNode, endDrag } = drag;
  const typeaheadRef = useRef<Typeahead>({ buffer: '', at: 0 });
  const hotkeyOpts = { target: containerRef };

  useHotkey(
    hotkeyOr(overrides, 'next', 'ArrowDown'),
    () => {
      if (!moveKeyboardDrag('down')) {
        stepFocus(nextFocusIndex);
      }
    },
    hotkeyOpts,
  );

  useHotkey(
    hotkeyOr(overrides, 'prev', 'ArrowUp'),
    () => {
      if (!moveKeyboardDrag('up')) {
        stepFocus(prevFocusIndex);
      }
    },
    hotkeyOpts,
  );

  useHotkey(
    hotkeyOr(overrides, 'expand', 'ArrowRight'),
    () => {
      // While lifted: nest into the previous sibling (kanban grammar).
      if (!moveKeyboardDrag('right')) {
        applyArrowAction(expandAction(flatNodes, focusedIndex));
      }
    },
    hotkeyOpts,
  );

  useHotkey(
    hotkeyOr(overrides, 'collapse', 'ArrowLeft'),
    () => {
      // While lifted: un-nest to after the current parent.
      if (!moveKeyboardDrag('left')) {
        applyArrowAction(collapseAction(flatNodes, focusedIndex));
      }
    },
    hotkeyOpts,
  );

  useHotkey(
    hotkeyOr(overrides, 'toggle', 'Space'),
    () => {
      // With reorder enabled, Space follows the WAI-ARIA drag grammar
      // (lift/drop); expand/collapse stays on ArrowRight/ArrowLeft + press.
      if (isKeyboardDragging()) {
        endDrag(true);
        return;
      }
      if (drag.canReorder) {
        liftFocusedNode();
        return;
      }
      const action = toggleAction(flatNodes, focusedIndex);
      if (action.kind === 'toggle') {
        toggleNode(action.node);
      }
    },
    hotkeyOpts,
  );

  useHotkey(
    hotkeyOr(overrides, 'select', 'Enter'),
    () => {
      if (isKeyboardDragging()) {
        endDrag(true);
        return;
      }
      const flat = elementAt(flatNodes, focusedIndex);
      if (flat) {
        onNodeSelect?.(flat.node);
      }
    },
    hotkeyOpts,
  );

  useHotkey(
    'Escape',
    () => {
      if (isKeyboardDragging()) {
        endDrag(false);
      }
    },
    hotkeyOpts,
  );

  useHotkey(
    hotkeyOr(overrides, 'first', 'Home'),
    () => {
      if (flatNodes.length > 0) {
        focusRow(0);
      }
    },
    hotkeyOpts,
  );

  useHotkey(
    hotkeyOr(overrides, 'last', 'End'),
    () => {
      if (flatNodes.length > 0) {
        focusRow(flatNodes.length - 1);
      }
    },
    hotkeyOpts,
  );

  // Typeahead: jump to the next row whose label starts with what was typed.
  return useCallback(
    (e: ReactKeyboardEvent) => {
      const index = typeaheadFor(e, flatNodes, focusedIndex, typeaheadRef.current, isDragging());
      if (index !== -1) {
        focusRow(index);
      }
    },
    [flatNodes, focusRow, focusedIndex, isDragging],
  );
};
