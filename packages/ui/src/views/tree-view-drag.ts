import type { FlashListRef } from '@shopify/flash-list';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, PointerEvent as ReactPointerEvent, RefObject, SetStateAction } from 'react';

import type { useTranslation } from '../shared/i18n';

import { elementAt } from './guards';
import { startLiftedPointerSession, useSettleWatch } from './lifted-drag-session';
import {
  describeTreeCancel,
  describeTreeDragState,
  flattenDndRows,
  indicatorForTarget,
  resolveTreeDrop,
  treeDropTargetForY,
  treeKeyboardLift,
  treeKeyboardMove,
} from './tree-view-dnd';
import type { TreeDragAnnouncement, TreeDropHit, TreeDropTarget, TreeMoveDirection } from './tree-view-dnd';
import {
  autoScrollTarget,
  canCommitDrop,
  canStartTreeDrag,
  ghostPoint,
  heightAbove,
  keyboardLiftFor,
  keyboardUi,
  lineScrollTarget,
  pointerLiftUi,
  pointerUi,
  resolveMoveFlip,
  settleFor,
  treeSettleDestination,
  withDropHit,
} from './tree-view-drag-math';
import type { PendingMoveFlip } from './tree-view-drag-math';
import { flattenVisibleIds } from './tree-view-motion';
import type { FlatNode, TreeDragUi, TreeMotion, TreeNode, TreeSettle, TreeViewProps } from './tree-view-types';

// ── State ───────────────────────────────────────────────────

/** The refs every drag hook shares: gesture bookkeeping and the latest drag session. */
const useDragRefs = <T>() => ({
  dragUiRef: useRef<TreeDragUi<T> | null>(null),
  scrollOffsetRef: useRef(0),
  pointerPosRef: useRef({ x: 0, y: 0 }),
  grabOffsetRef: useRef({ x: 0, y: 0 }),
  suppressClickRef: useRef(false),
  sessionCleanupRef: useRef<(() => void) | null>(null),
  autoScrollRafRef: useRef<number | null>(null),
  // A committed move's FLIP arms only once the consumer applies the move
  // (guarded by the expected visible order — a lie is worse than a jump).
  pendingMoveFlipRef: useRef<PendingMoveFlip | null>(null),
});

type DragRefs<T> = ReturnType<typeof useDragRefs<T>>;

/** Drag, settle and announcement state, with the drag mirrored into a ref for handlers. */
const useDragState = <T>({ dragUiRef, sessionCleanupRef }: DragRefs<T>) => {
  const [dragUi, setDragUi] = useState<TreeDragUi<T> | null>(null);
  const [settle, setSettle] = useState<TreeSettle<T> | null>(null);
  const clearSettle = useCallback(() => {
    setSettle(null);
  }, []);
  const [announcement, setAnnouncement] = useState('');
  // Scroll offset snapshot that re-renders the drop indicator while the list
  // scrolls mid-drag (the ref in the shared refs is the always-current value).
  const [dragScrollY, setDragScrollY] = useState(0);
  // oxlint-disable-next-line react/refs -- latest-value ref: handlers must see the committed drag state in the same render pass, never one commit behind
  dragUiRef.current = dragUi;
  useEffect(() => () => sessionCleanupRef.current?.(), [sessionCleanupRef]);
  return {
    dragUi,
    setDragUi,
    settle,
    setSettle,
    clearSettle,
    announcement,
    setAnnouncement,
    dragScrollY,
    setDragScrollY,
  };
};

type DragState<T> = ReturnType<typeof useDragState<T>>;

// ── Geometry ────────────────────────────────────────────────

interface GeometryOptions<T> {
  nodes: TreeNode<T>[];
  expandedIds: ReadonlySet<string>;
  flatNodes: FlatNode<T>[];
  getRowHeight: (id: string) => number;
  containerRef: RefObject<HTMLElement | null>;
}

/** Row order, content-coordinate tops and pointer hit-testing — pure math over the flattened rows. */
const useDragGeometry = <T>(
  { nodes, expandedIds, flatNodes, getRowHeight, containerRef }: GeometryOptions<T>,
  { scrollOffsetRef }: DragRefs<T>,
) => {
  const dndRows = useMemo(() => flattenDndRows(nodes, expandedIds), [nodes, expandedIds]);
  const visibleIds = useMemo(() => flatNodes.map((f) => f.node.id), [flatNodes]);

  /** Content-coordinate top of the visible row / insertion line at a flat index. */
  const topOfFlatIndex = useCallback(
    (flatIndex: number): number => heightAbove(visibleIds, flatIndex, getRowHeight),
    [getRowHeight, visibleIds],
  );

  /** Pointer y (client coords) → drop target + indicator, or null over the dragged subtree. */
  const hitTest = useCallback(
    (clientY: number, ui: TreeDragUi<T>): TreeDropHit | null => {
      const rect = containerRef.current?.getBoundingClientRect();
      return rect
        ? treeDropTargetForY({
            localY: clientY - rect.top + scrollOffsetRef.current,
            rows: dndRows,
            getHeight: getRowHeight,
            session: ui.session,
            draggedSubtree: ui.subtree,
          })
        : null;
    },
    [containerRef, dndRows, getRowHeight, scrollOffsetRef],
  );

  return { dndRows, visibleIds, topOfFlatIndex, hitTest };
};

type Geometry<T> = ReturnType<typeof useDragGeometry<T>>;

// ── Announcements ───────────────────────────────────────────

type TranslateFn = ReturnType<typeof useTranslation>['t'];

const announcementText = (t: TranslateFn, a: TreeDragAnnouncement, parent: string): string => {
  if (a.type === 'lift') {
    return t(
      'Lifted {{node}} in {{parent}}, position {{position}} of {{count}}. Use arrow keys to move, space to drop, escape to cancel.',
      { ...a, parent },
    );
  }
  if (a.type === 'move') {
    return t('Moved {{node}} to {{parent}}, position {{position}} of {{count}}.', { ...a, parent });
  }
  if (a.type === 'drop') {
    return t('Dropped {{node}} in {{parent}}, position {{position}} of {{count}}.', { ...a, parent });
  }
  return t('Movement cancelled. {{node}} returned to {{parent}}.', { ...a, parent });
};

const useDragAnnounce = (t: TranslateFn, setAnnouncement: Dispatch<SetStateAction<string>>) =>
  useCallback(
    (a: TreeDragAnnouncement) => {
      setAnnouncement(announcementText(t, a, a.parent ?? t('top level')));
    },
    [setAnnouncement, t],
  );

type Announce = ReturnType<typeof useDragAnnounce>;

// ── Auto-scroll near list edges (velocity ramps with proximity) ──

interface AutoScrollOptions<T> {
  refs: DragRefs<T>;
  state: DragState<T>;
  geometry: Geometry<T>;
  containerRef: RefObject<HTMLElement | null>;
  flashListRef: RefObject<FlashListRef<FlatNode<T>> | null>;
  rowCount: number;
}

const useDragAutoScroll = <T>({
  refs,
  state,
  geometry,
  containerRef,
  flashListRef,
  rowCount,
}: AutoScrollOptions<T>) => {
  const { dragUiRef, scrollOffsetRef, pointerPosRef, autoScrollRafRef } = refs;
  const { setDragUi, setDragScrollY } = state;
  const { hitTest, topOfFlatIndex } = geometry;

  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current);
    }
    autoScrollRafRef.current = null;
  }, [autoScrollRafRef]);

  const stepAutoScroll = useCallback(
    (ui: TreeDragUi<T>) => {
      const offset = scrollOffsetRef.current;
      const next = autoScrollTarget({
        rect: containerRef.current?.getBoundingClientRect(),
        pointerY: pointerPosRef.current.y,
        offset,
        getContentHeight: () => topOfFlatIndex(rowCount),
      });
      if (next === offset) {
        return;
      }
      scrollOffsetRef.current = next;
      flashListRef.current?.scrollToOffset({ offset: next, animated: false });
      setDragScrollY(next);
      const hit = hitTest(pointerPosRef.current.y, ui);
      setDragUi((prev) => prev && withDropHit(prev, hit));
    },
    [
      containerRef,
      flashListRef,
      hitTest,
      pointerPosRef,
      rowCount,
      scrollOffsetRef,
      setDragScrollY,
      setDragUi,
      topOfFlatIndex,
    ],
  );

  const startAutoScroll = useCallback(() => {
    stopAutoScroll();
    const tick = () => {
      const ui = pointerUi(dragUiRef.current);
      if (!ui) {
        autoScrollRafRef.current = null;
        return;
      }
      stepAutoScroll(ui);
      autoScrollRafRef.current = requestAnimationFrame(tick);
    };
    autoScrollRafRef.current = requestAnimationFrame(tick);
  }, [autoScrollRafRef, dragUiRef, stepAutoScroll, stopAutoScroll]);

  return { startAutoScroll, stopAutoScroll };
};

// ── Drop / cancel ───────────────────────────────────────────

interface DropOptions<T> {
  refs: DragRefs<T>;
  state: DragState<T>;
  geometry: Geometry<T>;
  announce: Announce;
  stopAutoScroll: () => void;
  nodes: TreeNode<T>[];
  expandedIds: ReadonlySet<string>;
  getRowHeight: (id: string) => number;
  containerRef: RefObject<HTMLElement | null>;
  onNodeMove: TreeViewProps<T>['onNodeMove'];
  hasTransition: boolean;
  setMotion: Dispatch<SetStateAction<TreeMotion | null>>;
}

const useDragDrop = <T>(options: DropOptions<T>) => {
  const { refs, state, geometry, announce, stopAutoScroll, nodes, expandedIds, getRowHeight, containerRef } = options;
  const { onNodeMove, hasTransition, setMotion } = options;
  const { dragUiRef, scrollOffsetRef, sessionCleanupRef, pendingMoveFlipRef } = refs;
  const { setDragUi, setSettle, settle, clearSettle } = state;
  const { visibleIds, dndRows } = geometry;

  const finishDrop = useCallback(
    (ui: TreeDragUi<T>, to: TreeDropTarget, expectedIds: string[] | null) => {
      if (expectedIds === null) {
        announce(describeTreeCancel(ui.session, nodes, ui.node.label));
        return;
      }
      if (hasTransition) {
        pendingMoveFlipRef.current = { prevIds: flattenVisibleIds(nodes, expandedIds), expectedIds };
      }
      announce(describeTreeDragState('drop', ui.session, nodes, ui.node.label));
      onNodeMove?.(ui.session.nodeId, to);
    },
    [announce, expandedIds, hasTransition, nodes, onNodeMove, pendingMoveFlipRef],
  );

  const endDrag = useCallback(
    (commit: boolean) => {
      const ui = dragUiRef.current;
      if (!ui) {
        return;
      }
      stopAutoScroll();
      sessionCleanupRef.current?.();
      sessionCleanupRef.current = null;
      const resolved = resolveTreeDrop(ui.session);
      const canCommit = canCommitDrop(commit, resolved, onNodeMove !== undefined);
      // Destination geometry from the post-move layout so the overlay
      // settles exactly onto the row's final slot.
      const { dest, expectedIds } = treeSettleDestination({
        nodes,
        expandedIds,
        nodeId: ui.session.nodeId,
        homeX: ui.homeX,
        to: resolved.to,
        canCommit,
        visibleIds,
        dndRows,
        getHeight: getRowHeight,
        scrollTop: scrollOffsetRef.current,
      });
      setDragUi(null);
      dragUiRef.current = null;
      setSettle(settleFor(ui, dest, canCommit));
      finishDrop(ui, resolved.to, expectedIds);
    },
    [
      dndRows,
      dragUiRef,
      expandedIds,
      finishDrop,
      getRowHeight,
      nodes,
      onNodeMove,
      scrollOffsetRef,
      sessionCleanupRef,
      setDragUi,
      setSettle,
      stopAutoScroll,
      visibleIds,
    ],
  );

  // Arm the move FLIP once the consumer applies the move: surviving rows
  // tween from their pre-move offsets (transform-only). If the
  // consumer renders anything other than the expected order, drop the FLIP.
  useLayoutEffect(() => {
    const pending = pendingMoveFlipRef.current;
    if (!pending) {
      return;
    }
    const { done, motion } = resolveMoveFlip(pending, visibleIds, getRowHeight);
    if (!done) {
      return;
    }
    pendingMoveFlipRef.current = null;
    if (motion) {
      setMotion(motion);
    }
  }, [getRowHeight, pendingMoveFlipRef, setMotion, visibleIds]);

  useSettleWatch(settle !== null, clearSettle, containerRef, '[data-treeview-overlay]');

  return endDrag;
};

// ── Pointer drag session (drag handle → window listeners) ───

interface PressOrigin {
  rowEl: HTMLElement;
  startX: number;
  startY: number;
  pointerType: string;
}

/** Claims the press (it must not select the row) and reads where it started. */
const takePress = (e: ReactPointerEvent<HTMLElement>): PressOrigin => {
  e.stopPropagation?.();
  const handleEl = e.currentTarget;
  return {
    rowEl: handleEl.closest<HTMLElement>('[data-treeview-row]') ?? handleEl,
    startX: e.clientX,
    startY: e.clientY,
    pointerType: e.pointerType ?? 'mouse',
  };
};

interface PointerDragOptions<T> {
  refs: DragRefs<T>;
  state: DragState<T>;
  geometry: Geometry<T>;
  announce: Announce;
  nodes: TreeNode<T>[];
  containerRef: RefObject<HTMLElement | null>;
  canReorder: boolean;
  cancelInitialScroll: () => void;
  startAutoScroll: () => void;
  endDrag: (commit: boolean) => void;
}

const usePointerDrag = <T>(options: PointerDragOptions<T>) => {
  const { refs, state, geometry, announce, nodes, containerRef, canReorder, cancelInitialScroll } = options;
  const { startAutoScroll, endDrag } = options;
  const { dragUiRef, scrollOffsetRef, pointerPosRef, grabOffsetRef, suppressClickRef, sessionCleanupRef } = refs;
  const { setDragUi, setSettle, setDragScrollY } = state;
  const { hitTest } = geometry;

  const beginPointerDrag = useCallback(
    (flat: FlatNode<T>, rowEl: HTMLElement, clientX: number, clientY: number): boolean => {
      const container = containerRef.current;
      if (container === null) {
        return false;
      }
      const session = treeKeyboardLift(nodes, flat.node.id);
      if (!session) {
        return false;
      }
      cancelInitialScroll();
      const rowRect = rowEl.getBoundingClientRect();
      grabOffsetRef.current = { x: clientX - rowRect.left, y: clientY - rowRect.top };
      pointerPosRef.current = { x: clientX, y: clientY };
      const ui = pointerLiftUi(flat, session, nodes, rowRect, container.getBoundingClientRect());
      setSettle(null);
      setDragScrollY(scrollOffsetRef.current);
      setDragUi(ui);
      dragUiRef.current = ui;
      announce(describeTreeDragState('lift', session, nodes, flat.node.label));
      startAutoScroll();
      return true;
    },
    [
      announce,
      cancelInitialScroll,
      containerRef,
      dragUiRef,
      grabOffsetRef,
      nodes,
      pointerPosRef,
      scrollOffsetRef,
      setDragScrollY,
      setDragUi,
      setSettle,
      startAutoScroll,
    ],
  );

  const handlePointerMove = useCallback(
    (me: PointerEvent) => {
      const pointer = { x: me.clientX, y: me.clientY };
      const ghost = ghostPoint(containerRef.current?.getBoundingClientRect(), pointer, grabOffsetRef.current);
      const ui = dragUiRef.current;
      if (!ui) {
        return;
      }
      const hit = hitTest(me.clientY, ui);
      setDragUi((prev) => prev && { ...withDropHit(prev, hit), ghost });
    },
    [containerRef, dragUiRef, grabOffsetRef, hitTest, setDragUi],
  );

  return useCallback(
    (flat: FlatNode<T>, e: ReactPointerEvent<HTMLElement>) => {
      if (!canStartTreeDrag(canReorder, typeof window !== 'undefined', dragUiRef.current !== null, e.button)) {
        return;
      }
      sessionCleanupRef.current?.();
      const press = takePress(e);
      startLiftedPointerSession({
        pointerType: press.pointerType,
        startX: press.startX,
        startY: press.startY,
        pointerRef: pointerPosRef,
        suppressClickRef,
        sessionCleanupRef,
        beginLift: (x, y) => beginPointerDrag(flat, press.rowEl, x, y),
        onDragMove: handlePointerMove,
        endDrag,
      });
    },
    [
      beginPointerDrag,
      canReorder,
      dragUiRef,
      endDrag,
      handlePointerMove,
      pointerPosRef,
      sessionCleanupRef,
      suppressClickRef,
    ],
  );
};

// ── Keyboard drag (kanban grammar mapped onto the tree) ─────

interface KeyboardDragOptions<T> {
  refs: DragRefs<T>;
  state: DragState<T>;
  geometry: Geometry<T>;
  announce: Announce;
  nodes: TreeNode<T>[];
  flatNodes: FlatNode<T>[];
  focusedIndex: number;
  getRowHeight: (id: string) => number;
  canReorder: boolean;
  cancelInitialScroll: () => void;
  scrollToIndex: (index: number) => void;
}

const useKeyboardDrag = <T>(options: KeyboardDragOptions<T>) => {
  const { refs, state, geometry, announce, nodes, flatNodes, focusedIndex, getRowHeight } = options;
  const { canReorder, cancelInitialScroll, scrollToIndex } = options;
  const { dragUiRef, scrollOffsetRef } = refs;
  const { setDragUi, setSettle, setDragScrollY } = state;
  const { dndRows } = geometry;

  const liftFocusedNode = useCallback((): boolean => {
    const ui =
      canReorder && !dragUiRef.current
        ? keyboardLiftFor(nodes, elementAt(flatNodes, focusedIndex), dndRows, getRowHeight)
        : null;
    if (!ui) {
      return false;
    }
    cancelInitialScroll();
    setSettle(null);
    setDragScrollY(scrollOffsetRef.current);
    setDragUi(ui);
    dragUiRef.current = ui;
    announce(describeTreeDragState('lift', ui.session, nodes, ui.node.label));
    return true;
  }, [
    announce,
    canReorder,
    cancelInitialScroll,
    dndRows,
    dragUiRef,
    flatNodes,
    focusedIndex,
    getRowHeight,
    nodes,
    scrollOffsetRef,
    setDragScrollY,
    setDragUi,
    setSettle,
  ]);

  const moveKeyboardDrag = useCallback(
    (direction: TreeMoveDirection): boolean => {
      const ui = keyboardUi(dragUiRef.current);
      if (!ui) {
        return false;
      }
      const next = treeKeyboardMove(ui.session, nodes, direction);
      // Boundary no-op still swallows the key.
      if (next === ui.session) {
        return true;
      }
      const indicator = indicatorForTarget(dndRows, next, next.target);
      const updated: TreeDragUi<T> = { ...ui, session: next, indicator };
      setDragUi(updated);
      dragUiRef.current = updated;
      const line = lineScrollTarget(indicator, flatNodes.length);
      if (line !== null) {
        scrollToIndex(line);
      }
      announce(describeTreeDragState('move', next, nodes, ui.node.label));
      return true;
    },
    [announce, dndRows, dragUiRef, flatNodes.length, nodes, scrollToIndex, setDragUi],
  );

  return { liftFocusedNode, moveKeyboardDrag };
};

// ── Orchestrator ────────────────────────────────────────────

export interface TreeDragOptions<T> {
  nodes: TreeNode<T>[];
  expandedIds: ReadonlySet<string>;
  flatNodes: FlatNode<T>[];
  focusedIndex: number;
  getRowHeight: (id: string) => number;
  containerRef: RefObject<HTMLElement | null>;
  flashListRef: RefObject<FlashListRef<FlatNode<T>> | null>;
  onNodeMove: TreeViewProps<T>['onNodeMove'];
  hasTransition: boolean;
  setMotion: Dispatch<SetStateAction<TreeMotion | null>>;
  cancelInitialScroll: () => void;
  scrollToIndex: (index: number) => void;
  t: TranslateFn;
}

/**
 * Drag-reorder (opt-in via `onNodeMove`). The ghost is an overlay clone
 * outside the FlashList (virtualization-safe); hit-testing is pure math over
 * the flattened rows + measured heights, so no DOM traversal of virtual cells.
 */
export const useTreeDrag = <T>(options: TreeDragOptions<T>) => {
  const { nodes, expandedIds, flatNodes, focusedIndex, getRowHeight, containerRef, flashListRef } = options;
  const { onNodeMove, hasTransition, setMotion, cancelInitialScroll, scrollToIndex, t } = options;
  const canReorder = Boolean(onNodeMove);
  const refs = useDragRefs<T>();
  const state = useDragState(refs);
  const geometry = useDragGeometry({ nodes, expandedIds, flatNodes, getRowHeight, containerRef }, refs);
  const announce = useDragAnnounce(t, state.setAnnouncement);
  const { startAutoScroll, stopAutoScroll } = useDragAutoScroll({
    refs,
    state,
    geometry,
    containerRef,
    flashListRef,
    rowCount: flatNodes.length,
  });
  const endDrag = useDragDrop({
    refs,
    state,
    geometry,
    announce,
    stopAutoScroll,
    nodes,
    expandedIds,
    getRowHeight,
    containerRef,
    onNodeMove,
    hasTransition,
    setMotion,
  });
  const handleDragHandlePointerDown = usePointerDrag({
    refs,
    state,
    geometry,
    announce,
    nodes,
    containerRef,
    canReorder,
    cancelInitialScroll,
    startAutoScroll,
    endDrag,
  });
  const keyboard = useKeyboardDrag({
    refs,
    state,
    geometry,
    announce,
    nodes,
    flatNodes,
    focusedIndex,
    getRowHeight,
    canReorder,
    cancelInitialScroll,
    scrollToIndex,
  });

  const { dragUiRef, scrollOffsetRef } = refs;
  const { setDragScrollY } = state;
  /** List scroll event: remember the offset (and re-render the drop indicator mid-drag). */
  const recordScroll = useCallback(
    (y: number) => {
      scrollOffsetRef.current = y;
      if (dragUiRef.current) {
        setDragScrollY(y);
      }
    },
    [dragUiRef, scrollOffsetRef, setDragScrollY],
  );
  const isDragging = useCallback(() => dragUiRef.current !== null, [dragUiRef]);
  const isKeyboardDragging = useCallback(() => keyboardUi(dragUiRef.current) !== null, [dragUiRef]);

  return {
    canReorder,
    dragUi: state.dragUi,
    settle: state.settle,
    announcement: state.announcement,
    dragScrollY: state.dragScrollY,
    topOfFlatIndex: geometry.topOfFlatIndex,
    suppressClickRef: refs.suppressClickRef,
    recordScroll,
    isDragging,
    isKeyboardDragging,
    endDrag,
    handleDragHandlePointerDown,
    ...keyboard,
  };
};
