/**
 * Pure tree model for the TreeView: flattening, expansion bookkeeping,
 * keyboard focus moves and typeahead. Platform-agnostic and side-effect free
 * (apart from the typeahead buffer it is handed) so it is unit-testable
 * without a DOM.
 */

import { elementAt } from './guards';
import { diffVisibleRows, flattenVisibleIds, isEmptyDiff } from './tree-view-motion';
import type { FlatNode, ScrollAttempt, TreeMotion, TreeNode } from './tree-view-types';

/** Typeahead window matching menu rows (DropdownMenu) and Finder/VS Code jump-to. */
const TYPEAHEAD_MS = 600;

export const collectBranchIds = <T>(items: TreeNode<T>[], into = new Set<string>()): Set<string> => {
  for (const { id, children } of items) {
    if (children !== undefined && children.length > 0) {
      into.add(id);
      collectBranchIds(children, into);
    }
  }
  return into;
};

/** Initial uncontrolled expansion: explicit ids win over expand-by-default. */
export const initialExpandedIds = <T>(
  nodes: TreeNode<T>[],
  defaultExpandedIds: string[] | undefined,
  expandByDefault: boolean,
): Set<string> => {
  if (defaultExpandedIds) {
    return new Set(defaultExpandedIds);
  }
  return expandByDefault ? collectBranchIds(nodes) : new Set();
};

/** The visible rows of a tree for an expansion state, in visual order. */
export const flattenTree = <T>(nodes: TreeNode<T>[], expandedIds: ReadonlySet<string>): FlatNode<T>[] => {
  const result: FlatNode<T>[] = [];
  const walk = (items: TreeNode<T>[], depth: number, parentId: string | null) => {
    for (const node of items) {
      const hasChildren = (node.children?.length ?? 0) > 0;
      const isExpanded = expandedIds.has(node.id);
      result.push({ node, depth, hasChildren, isExpanded, index: result.length, parentId });
      if (isExpanded && node.children) {
        walk(node.children, depth + 1, node.id);
      }
    }
  };
  walk(nodes, 0, null);
  return result;
};

/** True when two id sets hold exactly the same members. */
export const sameIdSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  a.size === b.size && [...a].every((id) => b.has(id));

/** The armed FLIP between two visible orders, or null when no row moves. */
export const armedBetween = (
  prevIds: readonly string[],
  nextIds: readonly string[],
  getHeight: (id: string) => number,
): TreeMotion | null => {
  const diff = diffVisibleRows(prevIds, nextIds, getHeight);
  return isEmptyDiff(diff) ? null : { phase: 'armed', ...diff };
};

/** The armed FLIP for an expansion change, or null when no visible row moves. */
export const armedMotion = <T>(
  nodes: TreeNode<T>[],
  previous: ReadonlySet<string>,
  next: ReadonlySet<string>,
  getHeight: (id: string) => number,
): TreeMotion | null => armedBetween(flattenVisibleIds(nodes, previous), flattenVisibleIds(nodes, next), getHeight);

/** An armed motion released to play; any other state is unchanged. */
export const releasedMotion = (motion: TreeMotion | null): TreeMotion | null =>
  motion?.phase === 'armed' ? { ...motion, phase: 'play' } : motion;

// ── Scroll helpers ──────────────────────────────────────────

/** True for a finite, strictly positive length (NaN and non-finite are unusable). */
export const isPositiveLength = (value: number): boolean => Number.isFinite(value) && value > 0;

/** True when `attempted` already scrolled to `target` at this viewport and content size. */
export const sameScrollAttempt = (
  attempted: ScrollAttempt | undefined,
  target: number,
  bounds: { width: number; height: number; contentHeight: number },
): boolean => {
  if (attempted === undefined) {
    return false;
  }
  const sameViewport = attempted.width === bounds.width && attempted.height === bounds.height;
  return sameViewport && attempted.target === target && attempted.contentHeight === bounds.contentHeight;
};

/** Whether the list moved on its own account (not by the restore we issued). */
export const isUserScroll = (attempted: ScrollAttempt | undefined, offset: number, knownOffset: number): boolean =>
  attempted === undefined && offset !== knownOffset;

/** Whether the pending initial restore has landed (tolerance once we issued a scroll, exact otherwise). */
export const initialScrollLanded = (
  initial: { offset: number; attempted?: ScrollAttempt },
  bounded: number,
  maxOffset: number,
): boolean => {
  const target = Math.min(initial.offset, maxOffset);
  return initial.attempted ? Math.abs(bounded - target) < 1 : bounded === target;
};

/** Whether a reveal expansion differs from the one already announced to the consumer. */
export const needsExpansionNotice = (notified: ReadonlySet<string> | undefined, next: ReadonlySet<string>): boolean =>
  !notified || !sameIdSet(notified, next);

/** Whether a row spanning [top, top + height) intersects the viewport at `offset`. */
export const rowIntersectsViewport = (top: number, height: number, offset: number, viewportHeight: number): boolean =>
  top < offset + viewportHeight && top + height > offset;

// ── Keyboard focus ──────────────────────────────────────────

export type TreeKeyAction<T> =
  | { kind: 'none' }
  | { kind: 'toggle'; node: TreeNode<T> }
  | { kind: 'focus'; index: number };

const NO_ACTION = { kind: 'none' } as const;

/** ArrowRight: collapsed → expand; expanded → first child (APG / Primer / Carbon / VS Code). */
export const expandAction = <T>(rows: FlatNode<T>[], focusedIndex: number): TreeKeyAction<T> => {
  const flat = elementAt(rows, focusedIndex);
  if (!flat?.hasChildren) {
    return NO_ACTION;
  }
  if (!flat.isExpanded) {
    return { kind: 'toggle', node: flat.node };
  }
  const child = focusedIndex + 1;
  return rows.at(child)?.parentId === flat.node.id ? { kind: 'focus', index: child } : NO_ACTION;
};

/** ArrowLeft: expanded → collapse; else climb to the parent (APG / Primer / Carbon / Finder). */
export const collapseAction = <T>(rows: FlatNode<T>[], focusedIndex: number): TreeKeyAction<T> => {
  const flat = elementAt(rows, focusedIndex);
  if (!flat) {
    return NO_ACTION;
  }
  if (flat.hasChildren && flat.isExpanded) {
    return { kind: 'toggle', node: flat.node };
  }
  if (flat.parentId === null || flat.parentId === '') {
    return NO_ACTION;
  }
  const parentIndex = rows.findIndex((f) => f.node.id === flat.parentId);
  return parentIndex === -1 ? NO_ACTION : { kind: 'focus', index: parentIndex };
};

/** Space without reorder: toggles the focused branch. */
export const toggleAction = <T>(rows: FlatNode<T>[], focusedIndex: number): TreeKeyAction<T> => {
  const flat = elementAt(rows, focusedIndex);
  return flat?.hasChildren ? { kind: 'toggle', node: flat.node } : NO_ACTION;
};

/** ArrowDown target: the first row from nowhere, otherwise one down, clamped. */
export const nextFocusIndex = (prev: number, count: number): number =>
  prev < 0 ? 0 : Math.min(prev + 1, Math.max(0, count - 1));

/** ArrowUp target: the last row from nowhere, otherwise one up, clamped. */
export const prevFocusIndex = (prev: number, count: number): number => (prev < 0 ? count - 1 : Math.max(prev - 1, 0));

// ── Typeahead ───────────────────────────────────────────────

export interface Typeahead {
  buffer: string;
  at: number;
}

interface KeyModifiers {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/** One printable character with no modifier; Space is left to toggle / lift. */
export const isTypeaheadKey = (key: string | undefined, modifiers: KeyModifiers): key is string => {
  const unmodified = !modifiers.ctrlKey && !modifiers.metaKey && !modifiers.altKey;
  return key !== undefined && key.length === 1 && key !== ' ' && unmodified;
};

/** Appends a key to the buffer (restarting after the window) and returns the lowercase query. */
export const advanceTypeahead = (state: Typeahead, key: string, now: number): string => {
  state.buffer = now - state.at > TYPEAHEAD_MS ? key : state.buffer + key;
  state.at = now;
  return state.buffer.toLowerCase();
};

/** The next row after `focusedIndex` (wrapping) whose label starts with the query, or -1. */
export const typeaheadIndex = <T>(rows: FlatNode<T>[], focusedIndex: number, query: string): number => {
  const start = focusedIndex >= 0 ? focusedIndex : -1;
  const count = rows.length;
  for (let i = 1; i <= count; i += 1) {
    const idx = (start + i) % count;
    if (rows[idx].node.label.toLowerCase().startsWith(query)) {
      return idx;
    }
  }
  return -1;
};
