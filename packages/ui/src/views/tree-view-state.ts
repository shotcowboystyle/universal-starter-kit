import { ensureKeyboardModalityTracking, wasKeyboardFocus } from '@repo/theme';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { findNodePath } from '../TreeSelect/tree-select-model';

import { armedMotion, flattenTree, initialExpandedIds, releasedMotion, sameIdSet } from './tree-view-model';
import type { TreeKeyAction } from './tree-view-model';
import type { FlatNode, TreeMotion, TreeNode, TreeViewProps } from './tree-view-types';

// ── Expansion ───────────────────────────────────────────────

type ExpansionOptions<T> = Pick<
  TreeViewProps<T>,
  'nodes' | 'defaultExpandedIds' | 'expandedIds' | 'onExpandedIdsChange'
> & { expandByDefault: boolean };

/** Expanded branch ids: controlled when `expandedIds` is given, otherwise internal. */
export const useTreeExpansion = <T>({
  nodes,
  defaultExpandedIds,
  expandedIds: controlledExpandedIds,
  onExpandedIdsChange,
  expandByDefault,
}: ExpansionOptions<T>) => {
  const [internalExpandedIds, setInternalExpandedIds] = useState<Set<string>>(() =>
    initialExpandedIds(nodes, defaultExpandedIds, expandByDefault),
  );
  const expandedIds = useMemo(
    () => (controlledExpandedIds === undefined ? internalExpandedIds : new Set(controlledExpandedIds)),
    [controlledExpandedIds, internalExpandedIds],
  );
  const setExpandedIds = useCallback(
    (next: ReadonlySet<string>) => {
      if (controlledExpandedIds === undefined) {
        setInternalExpandedIds(new Set(next));
      }
      onExpandedIdsChange?.([...next]);
    },
    [controlledExpandedIds, onExpandedIdsChange],
  );
  return { expandedIds, setExpandedIds };
};

/** Toggles a branch, first cancelling any pending initial scroll restore. */
export const useToggleNode = <T>(
  expandedIds: ReadonlySet<string>,
  setExpandedIds: (next: ReadonlySet<string>) => void,
  cancelInitialScroll: () => void,
  onNodeToggle: ((node: TreeNode<T>) => void) | undefined,
) =>
  useCallback(
    (node: TreeNode<T>) => {
      cancelInitialScroll();
      const next = new Set(expandedIds);
      if (next.has(node.id)) {
        next.delete(node.id);
      } else {
        next.add(node.id);
      }
      setExpandedIds(next);
      onNodeToggle?.(node);
    },
    [cancelInitialScroll, expandedIds, onNodeToggle, setExpandedIds],
  );

/** The visible rows for the current expansion. */
export const useFlatNodes = <T>(nodes: TreeNode<T>[], expandedIds: ReadonlySet<string>): FlatNode<T>[] =>
  useMemo(() => flattenTree(nodes, expandedIds), [nodes, expandedIds]);

/** Carbon: a collapsed ancestor of the selected node inherits a muted "contains selection" fill. */
export const useCollapsedSelectedAncestors = <T>(
  nodes: TreeNode<T>[],
  selectedId: string | undefined,
  expandedIds: ReadonlySet<string>,
): Set<string> =>
  useMemo(() => {
    const path = selectedId === undefined || selectedId === '' ? null : findNodePath(nodes, selectedId);
    return new Set(path?.filter((id) => !expandedIds.has(id)));
  }, [nodes, selectedId, expandedIds]);

// ── Expand/collapse motion (FLIP + enter fade; Axiom 4) ─────

interface MotionOptions<T> {
  nodes: TreeNode<T>[];
  expandedIds: ReadonlySet<string>;
  hasTransition: boolean;
  estimateSize: number;
}

export const useTreeMotion = <T>({ nodes, expandedIds, hasTransition, estimateSize }: MotionOptions<T>) => {
  const [motion, setMotion] = useState<TreeMotion | null>(null);
  const rowHeightsRef = useRef(new Map<string, number>());
  const getRowHeight = useCallback((id: string) => rowHeightsRef.current.get(id) ?? estimateSize, [estimateSize]);

  const previousExpandedIds = useRef(expandedIds);
  useLayoutEffect(() => {
    const previous = previousExpandedIds.current;
    previousExpandedIds.current = expandedIds;
    if (sameIdSet(previous, expandedIds)) {
      return;
    }
    setMotion(hasTransition ? armedMotion(nodes, previous, expandedIds, getRowHeight) : null);
  }, [expandedIds, nodes, hasTransition, getRowHeight]);

  // Release the FLIP one frame after the armed styles paint so the tween
  // runs from the previous layout to the new one.
  useLayoutEffect(() => {
    let raf: number | undefined;
    if (motion?.phase === 'armed') {
      raf = requestAnimationFrame(() => {
        setMotion(releasedMotion);
      });
    }
    return () => {
      if (raf !== undefined) {
        cancelAnimationFrame(raf);
      }
    };
  }, [motion]);

  return { motion, setMotion, rowHeightsRef, getRowHeight };
};

// ── Focus ───────────────────────────────────────────────────

interface FocusOptions<T> {
  flatNodes: FlatNode<T>[];
  scrollToIndex: (index: number) => void;
  toggleNode: (node: TreeNode<T>) => void;
}

/** Roving focus index and keyboard-ring flag (a React flag, not a render-time wasKeyboardFocus() read). */
export const useTreeFocus = <T>({ flatNodes, scrollToIndex, toggleNode }: FocusOptions<T>) => {
  const [focusedIndex, setFocusedIndex] = useState(-1);
  // Ring is a React flag, not a render-time wasKeyboardFocus() read —
  // Tab-away/Tab-back with the same activedescendant must still re-paint.
  const [keyboardRing, setKeyboardRing] = useState(false);
  // Axiom 12: the tree is one tab stop (aria-activedescendant pattern) — but
  // Tab-in with no active row painted NOTHING (ring suppressed on the
  // container, no row highlighted until an arrow was pressed). On
  // keyboard-origin focus, light up the first row so position is visible.
  if (typeof document !== 'undefined') {
    ensureKeyboardModalityTracking();
  }

  const handleContainerFocus = useCallback(() => {
    const kb = wasKeyboardFocus();
    setKeyboardRing(kb);
    if (kb) {
      setFocusedIndex((prev) => Math.max(prev, 0));
    }
  }, []);

  const handleContainerBlur = useCallback(() => {
    setKeyboardRing(false);
  }, []);

  const focusRow = useCallback(
    (index: number) => {
      setKeyboardRing(true);
      setFocusedIndex(index);
      scrollToIndex(index);
    },
    [scrollToIndex],
  );

  /** Moves focus with an arrow key: `pick` maps the current index to the next. */
  const stepFocus = useCallback(
    (pick: (prev: number, count: number) => number) => {
      setKeyboardRing(true);
      setFocusedIndex((prev) => {
        const next = pick(prev, flatNodes.length);
        scrollToIndex(next);
        return next;
      });
    },
    [flatNodes.length, scrollToIndex],
  );

  /** Applies an ArrowRight / ArrowLeft outcome. */
  const applyArrowAction = useCallback(
    (action: TreeKeyAction<T>) => {
      if (action.kind === 'toggle') {
        setKeyboardRing(true);
        toggleNode(action.node);
      } else if (action.kind === 'focus') {
        focusRow(action.index);
      }
    },
    [focusRow, toggleNode],
  );

  /** A row press: clears the ring, focuses the row, toggles a branch and reports the selection. */
  const focusRowByPress = useCallback((index: number) => {
    setKeyboardRing(false);
    setFocusedIndex(index);
  }, []);

  return {
    focusedIndex,
    keyboardRing,
    handleContainerFocus,
    handleContainerBlur,
    focusRow,
    stepFocus,
    applyArrowAction,
    focusRowByPress,
  };
};

export type TreeFocus<T> = ReturnType<typeof useTreeFocus<T>>;
