/**
 * Pure drag-reorder helpers for the TreeView component layer: settle
 * geometry, drag-session builders and gesture guards. Platform-agnostic and
 * side-effect free so they are unit-testable without a DOM (the tree-view-dnd
 * module owns the drop math itself).
 */

import { autoScrollVelocity, AUTO_SCROLL_EDGE_PX, AUTO_SCROLL_MAX_SPEED } from './kanban-dnd';
import { applyTreeMove, indicatorForTarget, subtreeIds, treeKeyboardLift } from './tree-view-dnd';
import type {
  TreeDndRow,
  TreeDragSession,
  TreeDropHit,
  TreeDropIndicator,
  TreeDropResult,
  TreeDropTarget,
} from './tree-view-dnd';
import { TREE_LIFT_SHADOW } from './tree-view-layout';
import { armedBetween } from './tree-view-model';
import { flattenVisibleIds } from './tree-view-motion';
import type { FlatNode, TreeDragUi, TreeMotion, TreeNode, TreeSettle } from './tree-view-types';

export interface Point {
  x: number;
  y: number;
}

/** Summed height of the first `count` rows of a visible order. */
export const heightAbove = (ids: readonly string[], count: number, getHeight: (id: string) => number): number =>
  ids.slice(0, Math.max(count, 0)).reduce((top, id) => top + getHeight(id), 0);

interface CommittedTopInput {
  nodeId: string;
  to: TreeDropTarget;
  expectedIds: readonly string[];
  visibleIds: readonly string[];
  dndRows: readonly TreeDndRow[];
  getHeight: (id: string) => number;
}

/** Content-coordinate top of the moved row's post-move slot (onto its parent when that parent is collapsed). */
const committedTop = ({ nodeId, to, expectedIds, visibleIds, dndRows, getHeight }: CommittedTopInput): number => {
  const destFlat = expectedIds.indexOf(nodeId);
  if (destFlat !== -1) {
    return heightAbove(expectedIds, destFlat, getHeight);
  }
  // Moved into a collapsed parent: the row will not be visible — settle the ghost onto the parent row instead.
  const parentIndex = to.parentId === null ? -1 : dndRows.findIndex((r) => r.id === to.parentId);
  return parentIndex === -1 ? 0 : heightAbove(visibleIds, parentIndex, getHeight);
};

export interface SettleInput<T> {
  nodes: TreeNode<T>[];
  expandedIds: ReadonlySet<string>;
  nodeId: string;
  /** Container-relative x every settle destination shares. */
  homeX: number;
  to: TreeDropTarget;
  canCommit: boolean;
  /** Ids of the rows currently visible, in order. */
  visibleIds: readonly string[];
  dndRows: readonly TreeDndRow[];
  getHeight: (id: string) => number;
  scrollTop: number;
}

export interface SettleDestination {
  dest: Point;
  /** Post-move visible order when committing; null for a cancel. */
  expectedIds: string[] | null;
}

/** Where the overlay settles (post-move slot when committing, origin slot otherwise) and the post-move visible order. */
export const treeSettleDestination = <T>(input: SettleInput<T>): SettleDestination => {
  const { nodes, expandedIds, nodeId, homeX, to, canCommit, visibleIds, dndRows, getHeight, scrollTop } = input;
  if (!canCommit) {
    const originFlat = visibleIds.indexOf(nodeId);
    const top = originFlat === -1 ? 0 : heightAbove(visibleIds, originFlat, getHeight);
    return { expectedIds: null, dest: { x: homeX, y: top - scrollTop } };
  }
  const expectedIds = flattenVisibleIds(applyTreeMove(nodes, nodeId, to), expandedIds);
  const top = committedTop({ nodeId, to, expectedIds, visibleIds, dndRows, getHeight });
  return { expectedIds, dest: { x: homeX, y: top - scrollTop } };
};

/** A drop only commits when it was asked to, lands somewhere new and the consumer handles moves. */
export const canCommitDrop = (
  commit: boolean,
  resolved: Pick<TreeDropResult, 'commit'>,
  hasHandler: boolean,
): boolean => commit && resolved.commit && hasHandler;

/** The overlay settle for a pointer drop (keyboard drags have no ghost to settle). */
export const settleFor = <T>(ui: TreeDragUi<T>, dest: Point, canCommit: boolean): TreeSettle<T> | null =>
  ui.mode === 'pointer'
    ? {
        node: ui.node,
        width: ui.width,
        height: ui.height,
        to: dest,
        ...(canCommit && { hideId: ui.session.nodeId }),
      }
    : null;

/** The drag when it is the pointer one. */
export const pointerUi = <T>(ui: TreeDragUi<T> | null): TreeDragUi<T> | null => (ui?.mode === 'pointer' ? ui : null);

/** The drag when it is the keyboard one. */
export const keyboardUi = <T>(ui: TreeDragUi<T> | null): TreeDragUi<T> | null => (ui?.mode === 'keyboard' ? ui : null);

/** The drag with a new hit-test result applied; unchanged when the pointer is over the dragged subtree. */
export const withDropHit = <T>(ui: TreeDragUi<T>, hit: TreeDropHit | null): TreeDragUi<T> =>
  hit ? { ...ui, session: { ...ui.session, target: hit.target }, indicator: hit.indicator } : ui;

/** Ghost origin that keeps the grabbed point under the pointer, relative to the list container. */
export const ghostPoint = (
  containerRect: { left: number; top: number } | undefined,
  pointer: Point,
  grab: Point,
): Point => ({
  x: pointer.x - (containerRect?.left ?? 0) - grab.x,
  y: pointer.y - (containerRect?.top ?? 0) - grab.y,
});

/** Whether a press on a drag handle may begin a drag. */
export const canStartTreeDrag = (
  canReorder: boolean,
  hasWindow: boolean,
  dragging: boolean,
  button: number | undefined,
): boolean => {
  const eligible = canReorder && hasWindow && !dragging;
  return eligible && (button === undefined || button === 0);
};

interface AutoScrollInput {
  rect: { top: number; bottom: number; height: number } | undefined;
  pointerY: number;
  offset: number;
  /** Total content height; only asked for when the pointer is actually at an edge. */
  getContentHeight: () => number;
}

/** The scroll offset auto-scroll moves to this frame (velocity ramps with edge proximity); unchanged when idle. */
export const autoScrollTarget = ({ rect, pointerY, offset, getContentHeight }: AutoScrollInput): number => {
  if (!rect) {
    return offset;
  }
  const vy = autoScrollVelocity({
    pos: pointerY,
    start: rect.top,
    end: rect.bottom,
    edge: AUTO_SCROLL_EDGE_PX,
    maxSpeed: AUTO_SCROLL_MAX_SPEED,
  });
  if (vy === 0) {
    return offset;
  }
  const max = Math.max(0, getContentHeight() - rect.height);
  return Math.min(max, Math.max(0, offset + vy));
};

/** Row index to scroll into view for a line indicator, or null for nest-into / no rows. */
export const lineScrollTarget = (indicator: TreeDropIndicator, rowCount: number): number | null =>
  indicator.kind === 'line' && rowCount > 0 ? Math.min(indicator.flatIndex, rowCount - 1) : null;

// ── Session builders ────────────────────────────────────────

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** UI state for a pointer lift: the ghost starts exactly over the row it came from. */
export const pointerLiftUi = <T>(
  flat: FlatNode<T>,
  session: TreeDragSession,
  nodes: TreeNode<T>[],
  rowRect: Rect,
  containerRect: Rect,
): TreeDragUi<T> => ({
  mode: 'pointer',
  node: flat.node,
  session,
  subtree: subtreeIds(nodes, flat.node.id),
  sourceDepth: flat.depth,
  homeX: rowRect.left - containerRect.left,
  width: rowRect.width,
  height: rowRect.height,
  indicator: null,
  ghost: { x: rowRect.left - containerRect.left, y: rowRect.top - containerRect.top },
});

/** UI state for a keyboard lift: no ghost, just the insertion indicator at the source slot. */
export const keyboardLiftUi = <T>(
  flat: FlatNode<T>,
  session: TreeDragSession,
  nodes: TreeNode<T>[],
  dndRows: readonly TreeDndRow[],
  height: number,
): TreeDragUi<T> => ({
  mode: 'keyboard',
  node: flat.node,
  session,
  subtree: subtreeIds(nodes, flat.node.id),
  sourceDepth: flat.depth,
  homeX: 0,
  width: 0,
  height,
  indicator: indicatorForTarget(dndRows, session, session.target),
});

// ── Move FLIP ───────────────────────────────────────────────

const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);

export interface PendingMoveFlip {
  prevIds: string[];
  expectedIds: string[];
}

export type MoveFlipPhase = 'waiting' | 'discard' | 'arm';

/** Where a committed move's FLIP stands once the consumer re-renders: not applied yet, applied as expected, or something else. */
export const moveFlipPhase = (pending: PendingMoveFlip, currentIds: readonly string[]): MoveFlipPhase => {
  if (sameIds(currentIds, pending.prevIds)) {
    return 'waiting';
  }
  return sameIds(currentIds, pending.expectedIds) ? 'arm' : 'discard';
};

/** A keyboard lift for the focused row, or null when there is no row or it cannot be lifted. */
export const keyboardLiftFor = <T>(
  nodes: TreeNode<T>[],
  flat: FlatNode<T> | undefined,
  dndRows: readonly TreeDndRow[],
  getHeight: (id: string) => number,
): TreeDragUi<T> | null => {
  const session = flat && treeKeyboardLift(nodes, flat.node.id);
  return flat && session ? keyboardLiftUi(flat, session, nodes, dndRows, getHeight(flat.node.id)) : null;
};

export interface MoveFlipResolution {
  /** False while the consumer has not applied the move yet. */
  done: boolean;
  motion: TreeMotion | null;
}

/** Resolves a pending move FLIP against the rendered order. */
export const resolveMoveFlip = (
  pending: PendingMoveFlip,
  currentIds: readonly string[],
  getHeight: (id: string) => number,
): MoveFlipResolution => {
  const phase = moveFlipPhase(pending, currentIds);
  if (phase === 'waiting') {
    return { done: false, motion: null };
  }
  return { done: true, motion: phase === 'arm' ? armedBetween(pending.prevIds, pending.expectedIds, getHeight) : null };
};

export interface OverlayModel<T> {
  node: TreeNode<T>;
  /** Pointer mode tracks the finger; settling leaps to its destination. */
  phase: 'pointer' | 'settling';
  hasChildren: boolean;
  x: number;
  y: number;
  width: number | undefined;
  height: number | undefined;
}

/** The ghost's top-left: the pointer drag's 1:1 position, or the settle destination. */
const overlayOrigin = <T>(pointer: TreeDragUi<T> | null, settle: TreeSettle<T> | null): Point => {
  const at = pointer ? pointer.ghost : settle?.to;
  return { x: at?.x ?? 0, y: at?.y ?? 0 };
};

/** The ghost's size: the drag's chrome while carried, the settle's once released. */
const overlaySize = <T>(dragUi: TreeDragUi<T> | null, settle: TreeSettle<T> | null) => ({
  width: dragUi?.width ?? settle?.width,
  height: dragUi?.height ?? settle?.height,
});

/** What the ghost overlay shows and where: the pointer drag's 1:1 clone, or the settle destination; null when idle. */
export const dragOverlayModel = <T>(
  dragUi: TreeDragUi<T> | null,
  settle: TreeSettle<T> | null,
): OverlayModel<T> | null => {
  const pointer = dragUi?.mode === 'pointer' ? dragUi : null;
  const node = pointer ? pointer.node : settle?.node;
  if (node === undefined) {
    return null;
  }
  return {
    node,
    phase: dragUi ? 'pointer' : 'settling',
    hasChildren: (node.children?.length ?? 0) > 0,
    ...overlayOrigin(pointer, settle),
    ...overlaySize(dragUi, settle),
  };
};

/** The overlay row's lift: scaled and shadowed while carried, flat while settling. */
export const overlayLift = (phase: OverlayModel<unknown>['phase']) =>
  phase === 'pointer' ? { scale: 1.03, ...TREE_LIFT_SHADOW } : { scale: 1 };
