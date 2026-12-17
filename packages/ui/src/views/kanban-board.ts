import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import type { ScrollView as RNScrollView } from 'react-native';

import type { useTranslation } from '../shared/i18n';

import { isDomElement } from './dom-interop';
import { elementAt } from './guards';
import type { ColumnHandle, OverlayApi } from './kanban-column';
import { CARD_INSET_PX } from './kanban-column';
import {
  AUTO_SCROLL_EDGE_PX,
  AUTO_SCROLL_MAX_SPEED,
  autoScrollVelocity,
  describeCancel,
  describeDragState,
  gapPosition,
  insertionIndexForY,
  keyboardLift,
  keyboardMove,
  resolveDrop,
} from './kanban-dnd';
import type {
  KanbanAnnouncement,
  KanbanBoardColumnSnapshot,
  KanbanDropResult,
  KanbanDropTarget,
  KanbanMoveDirection,
} from './kanban-dnd';
import type { KanbanBaseProps, KanbanColumn } from './kanban-shared';
import { canEmitDrop, emitKanbanDrop, kanbanBoardSnapshot, runFrameLoop, useAutoScrollStop } from './kanban-shared';
import { startLiftedPointerSession, useSettleWatch } from './lifted-drag-session';

type TranslateFn = ReturnType<typeof useTranslation>['t'];

const kanbanAnnouncementText = (t: TranslateFn, a: KanbanAnnouncement): string => {
  if (a.type === 'lift') {
    return t(
      'Lifted {{card}} in {{column}}, position {{position}} of {{count}}. Use arrow keys to move, space to drop, escape to cancel.',
      a,
    );
  }
  if (a.type === 'move') {
    return t('Moved {{card}} to {{column}}, position {{position}} of {{count}}.', a);
  }
  if (a.type === 'drop') {
    return t('Dropped {{card}} in {{column}}, position {{position}} of {{count}}.', a);
  }
  return t('Movement cancelled. {{card}} returned to {{column}}.', a);
};

interface Point {
  x: number;
  y: number;
}

export interface DragSession<T> {
  mode: 'pointer' | 'keyboard';
  item: T;
  /** Stable key when getItemKey is provided (used to hide the real card while settling). */
  itemKey?: string | number;
  itemLabel: string;
  sourceColumnId: string;
  sourceIndex: number;
  /** Dragged slot size in px (wrapper height including gap padding). */
  size: number;
  /** Card chrome width/height for the overlay. */
  width: number;
  height: number;
  target: KanbanDropTarget;
  /** Board-relative overlay position for keyboard mode. */
  keyboardPos?: Point;
  /** Board-relative card position at lift time (first overlay paint). */
  initialPos?: Point;
}

export interface SettleSession<T> {
  item: T;
  itemKey?: string | number;
  width: number;
  height: number;
  to: Point;
}

type SourceRef = Pick<DragSession<unknown>, 'sourceColumnId' | 'sourceIndex'>;

/** The dragged card's index when the column is its source, otherwise null. */
const sourceIndexIn = (columnId: string, session: SourceRef): number | null =>
  columnId === session.sourceColumnId ? session.sourceIndex : null;

const sameTarget = (a: KanbanDropTarget, b: KanbanDropTarget): boolean =>
  a.columnId === b.columnId && a.index === b.index;

/** The drag with a new drop target; unchanged when there is no drag or the target did not move. */
const withTarget = <T>(prev: DragSession<T> | null, target: KanbanDropTarget): DragSession<T> | null => {
  if (!prev || sameTarget(prev.target, target)) {
    return prev;
  }
  return { ...prev, target };
};

interface DropPlacement {
  canCommit: boolean;
  place: KanbanDropResult['to'];
}

/** Where a finished drag settles and whether it commits: a committed drop settles on the target gap, anything else back on the origin. */
export const dropPlacement = <T>(
  commit: boolean,
  resolved: KanbanDropResult,
  handlers: Pick<KanbanBaseProps<T>, 'onCardMove' | 'onCardReorder'>,
): DropPlacement => {
  const canCommit = commit && canEmitDrop(resolved, handlers);
  return { canCommit, place: canCommit ? resolved.to : resolved.from };
};

/** The overlay's settle target for a finished drag, or null when the destination is not on screen. */
export const settleOf = <T>(session: DragSession<T>, to: Point | null): SettleSession<T> | null =>
  to && { item: session.item, itemKey: session.itemKey, width: session.width, height: session.height, to };

// ── Board refs and drag state ─────────────────────────────────

/** The refs every drag hook shares: board nodes, the column registry and the live gesture bookkeeping. */
const useBoardRefs = <T>() => ({
  containerRef: useRef<HTMLElement | null>(null),
  boardScrollRef: useRef<RNScrollView>(null),
  columnHandles: useRef(new Map<string, ColumnHandle>()),
  dragRef: useRef<DragSession<T> | null>(null),
  overlayApiRef: useRef<OverlayApi | null>(null),
  pointerRef: useRef<Point>({ x: 0, y: 0 }),
  grabOffsetRef: useRef<Point>({ x: 0, y: 0 }),
  hoverColumnRef: useRef<string | null>(null),
  suppressClickRef: useRef(false),
  sessionCleanupRef: useRef<(() => void) | null>(null),
});

type BoardRefs<T> = ReturnType<typeof useBoardRefs<T>>;

/** Drag and settle sessions plus the live-region announcement. */
const useDragState = <T>(dragRef: RefObject<DragSession<T> | null>) => {
  const [drag, setDrag] = useState<DragSession<T> | null>(null);
  const [settle, setSettle] = useState<SettleSession<T> | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const clearSettle = useCallback(() => {
    setSettle(null);
  }, []);
  // oxlint-disable-next-line react/refs -- latest-value ref: handlers must see the committed drag state in the same render pass, never one commit behind
  dragRef.current = drag;
  return { drag, setDrag, settle, setSettle, clearSettle, announcement, setAnnouncement };
};

type DragState<T> = ReturnType<typeof useDragState<T>>;

// ── Geometry ──────────────────────────────────────────────────

const cardStart = (handle: ColumnHandle, index: number, estimateSize: number): number => {
  const found = handle.getVirtualState().items.find((it) => it.index === index);
  return found ? found.start : index * estimateSize;
};

/** Board-relative rect of the card chrome for an insertion gap. */
const gapRect = (
  handle: ColumnHandle | undefined,
  container: HTMLElement | null,
  gapIndex: number,
  session: Pick<DragSession<unknown>, 'size'> & { sourceIndex: number | null },
  estimateSize: number,
): Point | null => {
  if (!handle?.scrollEl || !container) {
    return null;
  }
  const state = handle.getVirtualState();
  const gapY = gapPosition({
    gapIndex,
    sourceIndex: session.sourceIndex,
    count: state.count,
    size: session.size,
    totalSize: state.totalSize,
    getStart: (index) => cardStart(handle, index, estimateSize),
  });
  const scrollRect = handle.scrollEl.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();
  return {
    x: scrollRect.left - containerRect.left + CARD_INSET_PX,
    y: scrollRect.top - containerRect.top + gapY - handle.scrollEl.scrollTop + CARD_INSET_PX,
  };
};

/** The column under a point, or null outside every column. */
const columnIdAtPoint = (clientX: number, clientY: number): string | null => {
  const columnEl = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-kanban-column]');
  const columnId = columnEl?.dataset.kanbanColumn;
  return columnId === undefined || columnId === '' ? null : columnId;
};

/** Insertion index for a pointer Y inside one column's scroller. */
const insertionIndexInColumn = (
  handle: ColumnHandle,
  scrollEl: HTMLElement,
  clientY: number,
  session: Pick<DragSession<unknown>, 'size'> & { sourceIndex: number | null },
): number => {
  const rect = scrollEl.getBoundingClientRect();
  const state = handle.getVirtualState();
  return insertionIndexForY({
    localY: clientY - rect.top + scrollEl.scrollTop,
    items: state.items,
    sourceIndex: session.sourceIndex,
    count: state.count,
    size: session.size,
  });
};

/** Registry of column geometry handles and the hit-testing / rect math built on it. */
const useBoardGeometry = <T>(refs: BoardRefs<T>, estimateSize: number) => {
  const { containerRef, boardScrollRef, columnHandles, hoverColumnRef } = refs;

  const registerColumn = useCallback(
    (id: string, handle: ColumnHandle | null) => {
      if (handle) {
        columnHandles.current.set(id, handle);
      } else {
        columnHandles.current.delete(id);
      }
    },
    [columnHandles],
  );

  const gapRectInBoard = useCallback(
    (columnId: string, gapIndex: number, session: DragSession<T>): Point | null =>
      gapRect(
        columnHandles.current.get(columnId),
        containerRef.current,
        gapIndex,
        { size: session.size, sourceIndex: sourceIndexIn(columnId, session) },
        estimateSize,
      ),
    [columnHandles, containerRef, estimateSize],
  );

  /** Pointer position → drop target. Falls back to the origin slot so drops outside cancel. */
  const hitTest = useCallback(
    (clientX: number, clientY: number, session: DragSession<T>): KanbanDropTarget => {
      const columnId = columnIdAtPoint(clientX, clientY);
      hoverColumnRef.current = columnId;
      if (columnId === null) {
        return { columnId: session.sourceColumnId, index: session.sourceIndex };
      }
      const handle = columnHandles.current.get(columnId);
      if (!handle?.scrollEl) {
        return { columnId, index: 0 };
      }
      const index = insertionIndexInColumn(handle, handle.scrollEl, clientY, {
        size: session.size,
        sourceIndex: sourceIndexIn(columnId, session),
      });
      return { columnId, index };
    },
    [columnHandles, hoverColumnRef],
  );

  const getBoardScrollEl = useCallback((): HTMLElement | null => {
    const node: unknown = boardScrollRef.current?.getScrollableNode?.() ?? boardScrollRef.current;
    return isDomElement(node) ? node : null;
  }, [boardScrollRef]);

  return { registerColumn, gapRectInBoard, hitTest, getBoardScrollEl };
};

type Geometry<T> = ReturnType<typeof useBoardGeometry<T>>;

// ── Auto-scroll and drop ──────────────────────────────────────

const handleOf = (handles: Map<string, ColumnHandle>, columnId: string | null): ColumnHandle | undefined =>
  columnId === null ? undefined : handles.get(columnId);

/** Scrolls the hovered column near its top/bottom edge; returns the velocity applied. */
const scrollColumnAtEdge = (handle: ColumnHandle | undefined, y: number): number => {
  if (!handle?.scrollEl) {
    return 0;
  }
  const rect = handle.scrollEl.getBoundingClientRect();
  const vy = autoScrollVelocity({
    pos: y,
    start: rect.top,
    end: rect.bottom,
    edge: AUTO_SCROLL_EDGE_PX,
    maxSpeed: AUTO_SCROLL_MAX_SPEED,
  });
  if (vy !== 0) {
    handle.scrollEl.scrollTop += vy;
  }
  return vy;
};

/** Scrolls the board near its left/right edge; returns the velocity applied. */
const scrollBoardAtEdge = (boardEl: HTMLElement | null, x: number): number => {
  if (!boardEl) {
    return 0;
  }
  const rect = boardEl.getBoundingClientRect();
  const vx = autoScrollVelocity({
    pos: x,
    start: rect.left,
    end: rect.right,
    edge: AUTO_SCROLL_EDGE_PX,
    maxSpeed: AUTO_SCROLL_MAX_SPEED,
  });
  if (vx !== 0) {
    boardEl.scrollLeft += vx;
  }
  return vx;
};

interface DropOptions<T> {
  refs: BoardRefs<T>;
  state: DragState<T>;
  geometry: Geometry<T>;
  board: KanbanBoardColumnSnapshot[];
  announce: (a: KanbanAnnouncement) => void;
  onCardMove: KanbanBaseProps<T>['onCardMove'];
  onCardReorder: KanbanBaseProps<T>['onCardReorder'];
}

/** Auto-scroll while a pointer drag hovers an edge (velocity ramps with proximity), and the drop / cancel. */
const useDropAndAutoScroll = <T>({
  refs,
  state,
  geometry,
  board,
  announce,
  onCardMove,
  onCardReorder,
}: DropOptions<T>) => {
  const { dragRef, pointerRef, hoverColumnRef, columnHandles, sessionCleanupRef } = refs;
  const { setDrag, setSettle } = state;
  const { hitTest, getBoardScrollEl, gapRectInBoard } = geometry;
  const { autoScrollRafRef, stopAutoScroll } = useAutoScrollStop();

  const startAutoScroll = useCallback(() => {
    stopAutoScroll();
    runFrameLoop(autoScrollRafRef, () => {
      const session = dragRef.current;
      if (session?.mode !== 'pointer') {
        return false;
      }
      const { x, y } = pointerRef.current;
      const handle = handleOf(columnHandles.current, hoverColumnRef.current);
      const moved = Math.abs(scrollColumnAtEdge(handle, y)) + Math.abs(scrollBoardAtEdge(getBoardScrollEl(), x));
      if (moved > 0) {
        const target = hitTest(x, y, session);
        setDrag((prev) => withTarget(prev, target));
      }
      return true;
    });
  }, [
    autoScrollRafRef,
    columnHandles,
    dragRef,
    getBoardScrollEl,
    hitTest,
    hoverColumnRef,
    pointerRef,
    setDrag,
    stopAutoScroll,
  ]);

  const endDrag = useCallback(
    (commit: boolean) => {
      const session = dragRef.current;
      if (!session) {
        return;
      }
      stopAutoScroll();
      sessionCleanupRef.current?.();
      sessionCleanupRef.current = null;

      const resolved = resolveDrop(session);
      const { canCommit, place } = dropPlacement(commit, resolved, { onCardMove, onCardReorder });

      setDrag(null);
      setSettle(settleOf(session, gapRectInBoard(place.columnId, place.index, session)));

      if (canCommit) {
        announce(describeDragState('drop', session, board, session.itemLabel));
        emitKanbanDrop(session.item, resolved, { onCardMove, onCardReorder });
      } else {
        announce(describeCancel(session, board, session.itemLabel));
      }
    },
    [
      announce,
      board,
      dragRef,
      gapRectInBoard,
      onCardMove,
      onCardReorder,
      sessionCleanupRef,
      setDrag,
      setSettle,
      stopAutoScroll,
    ],
  );

  return { startAutoScroll, endDrag };
};

// ── Pointer drag ──────────────────────────────────────────────

interface LiftOptions<T> {
  refs: BoardRefs<T>;
  state: DragState<T>;
  board: KanbanBoardColumnSnapshot[];
  announce: (a: KanbanAnnouncement) => void;
  getItemKey: KanbanBaseProps<T>['getItemKey'];
  getItemLabel: KanbanBaseProps<T>['getItemLabel'];
  t: TranslateFn;
}

/** Stable key and screen-reader label of a card. */
const useDescribeItem = <T>({
  getItemKey,
  getItemLabel,
  t,
}: Pick<LiftOptions<T>, 'getItemKey' | 'getItemLabel' | 't'>) =>
  useCallback(
    (item: T, index: number) => ({
      itemKey: getItemKey?.(item, index),
      itemLabel: getItemLabel?.(item) ?? t('Card'),
    }),
    [getItemKey, getItemLabel, t],
  );

type DescribeItem<T> = ReturnType<typeof useDescribeItem<T>>;

/** Whether a press may start a drag: drag is enabled, nothing is dragging and it is the primary button. */
const canStartPointerDrag = (canDrag: boolean, dragging: boolean, button: number | null | undefined): boolean =>
  canDrag && !dragging && (button == null || button === 0);

/** The overlay position that keeps the grabbed point under the pointer, relative to the board. */
export const pointerOverlayPos = (
  rect: Pick<DOMRect, 'left' | 'top'> | undefined,
  pointer: Point,
  grabOffset: Point,
): Point => ({ x: pointer.x - (rect?.left ?? 0) - grabOffset.x, y: pointer.y - (rect?.top ?? 0) - grabOffset.y });

interface PointerDragOptions<T> extends LiftOptions<T> {
  canDrag: boolean;
  geometry: Geometry<T>;
  describeItem: DescribeItem<T>;
  startAutoScroll: () => void;
  endDrag: (commit: boolean) => void;
}

/** Pointer lift (threshold for mouse, long press for touch), tracking and the window session. */
const usePointerDrag = <T>({
  refs,
  state,
  board,
  announce,
  canDrag,
  geometry,
  describeItem,
  startAutoScroll,
  endDrag,
}: PointerDragOptions<T>) => {
  const { containerRef, dragRef, overlayApiRef, pointerRef, grabOffsetRef, hoverColumnRef, suppressClickRef } = refs;
  const { sessionCleanupRef } = refs;
  const { setDrag, setSettle } = state;
  const { hitTest } = geometry;

  const beginDrag = useCallback(
    (item: T, columnId: string, index: number, cardEl: HTMLElement, clientX: number, clientY: number): boolean => {
      const wrapper = cardEl.closest<HTMLElement>('[data-index]');
      const container = containerRef.current;
      if (!wrapper || !container) {
        return false;
      }
      const cardRect = cardEl.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      grabOffsetRef.current = { x: clientX - cardRect.left, y: clientY - cardRect.top };
      pointerRef.current = { x: clientX, y: clientY };
      hoverColumnRef.current = columnId;
      const session: DragSession<T> = {
        mode: 'pointer',
        item,
        ...describeItem(item, index),
        sourceColumnId: columnId,
        sourceIndex: index,
        size: wrapper.getBoundingClientRect().height,
        width: cardRect.width,
        height: cardRect.height,
        target: { columnId, index },
        initialPos: {
          x: cardRect.left - containerRect.left,
          y: cardRect.top - containerRect.top,
        },
      };
      setSettle(null);
      setDrag(session);
      dragRef.current = session;
      announce(describeDragState('lift', session, board, session.itemLabel));
      startAutoScroll();
      return true;
    },
    [
      announce,
      board,
      containerRef,
      describeItem,
      dragRef,
      grabOffsetRef,
      hoverColumnRef,
      pointerRef,
      setDrag,
      setSettle,
      startAutoScroll,
    ],
  );

  return useCallback(
    (item: T, columnId: string, index: number, e: ReactPointerEvent<HTMLElement>) => {
      if (!canStartPointerDrag(canDrag, dragRef.current !== null, e.button)) {
        return;
      }
      sessionCleanupRef.current?.();

      const cardEl = e.currentTarget;
      startLiftedPointerSession({
        pointerType: e.pointerType ?? 'mouse',
        startX: e.clientX,
        startY: e.clientY,
        pointerRef,
        suppressClickRef,
        sessionCleanupRef,
        beginLift: (x, y) => beginDrag(item, columnId, index, cardEl, x, y),
        onDragMove: (me) => {
          const pos = pointerOverlayPos(
            containerRef.current?.getBoundingClientRect(),
            { x: me.clientX, y: me.clientY },
            grabOffsetRef.current,
          );
          overlayApiRef.current?.setPointer(pos.x, pos.y);
          const session = dragRef.current;
          if (session) {
            const target = hitTest(me.clientX, me.clientY, session);
            setDrag((prev) => withTarget(prev, target));
          }
        },
        endDrag,
      });
    },
    [
      beginDrag,
      canDrag,
      containerRef,
      dragRef,
      endDrag,
      grabOffsetRef,
      hitTest,
      overlayApiRef,
      pointerRef,
      sessionCleanupRef,
      setDrag,
      suppressClickRef,
    ],
  );
};

// ── Keyboard drag (WAI-ARIA pattern) ──────────────────────────

/** The running keyboard drag, if that is what is running. */
export const activeKeyboardSession = <T>(session: DragSession<T> | null): DragSession<T> | null =>
  session?.mode === 'keyboard' ? session : null;

interface LiftCandidate<T> {
  column: KanbanColumn<T>;
  item: T;
  target: KanbanDropTarget;
}

/** The focused card of a board, if the cursor is on one. */
export const focusedCardAt = <T>(
  columns: KanbanColumn<T>[],
  focusedCol: number,
  focusedCard: number,
): { column: KanbanColumn<T>; item: T } | null => {
  const column = elementAt(columns, focusedCol);
  const item = column === undefined ? undefined : elementAt(column.items, focusedCard);
  return column === undefined || item == null ? null : { column, item };
};

const liftCandidate = <T>(
  columns: KanbanColumn<T>[],
  board: KanbanBoardColumnSnapshot[],
  focusedCol: number,
  focusedCard: number,
): LiftCandidate<T> | null => {
  const hit = focusedCardAt(columns, focusedCol, focusedCard);
  const kb = hit && keyboardLift(board, hit.column.id, focusedCard);
  return hit && kb ? { ...hit, target: kb.target } : null;
};

/** The card wrapper and chrome of a rendered card, or null while it is virtualized away. */
const renderedCardElements = (
  scrollEl: HTMLElement | null | undefined,
  index: number,
): { wrapper: HTMLElement; cardEl: HTMLElement } | null => {
  const wrapper = scrollEl?.querySelector<HTMLElement>(`[data-index="${index}"]`);
  if (!wrapper) {
    return null;
  }
  const firstChild = wrapper.firstElementChild;
  return { wrapper, cardEl: isDomElement(firstChild) ? firstChild : wrapper };
};

interface KeyboardLiftInput<T> {
  columns: KanbanColumn<T>[];
  board: KanbanBoardColumnSnapshot[];
  focusedCol: number;
  focusedCard: number;
  handles: Map<string, ColumnHandle>;
  describeItem: DescribeItem<T>;
}

/** The keyboard drag session for the focused card, or null when no card is focused or it is virtualized away. */
const keyboardLiftSession = <T>(input: KeyboardLiftInput<T>): DragSession<T> | null => {
  const { columns, board, focusedCol, focusedCard, handles, describeItem } = input;
  const candidate = liftCandidate(columns, board, focusedCol, focusedCard);
  if (!candidate) {
    return null;
  }
  const els = renderedCardElements(handles.get(candidate.column.id)?.scrollEl, focusedCard);
  if (!els) {
    return null;
  }
  const wrapperRect = els.wrapper.getBoundingClientRect();
  const cardRect = els.cardEl.getBoundingClientRect();
  return {
    mode: 'keyboard',
    item: candidate.item,
    ...describeItem(candidate.item, focusedCard),
    sourceColumnId: candidate.column.id,
    sourceIndex: focusedCard,
    size: wrapperRect.height,
    width: cardRect.width,
    height: cardRect.height,
    target: candidate.target,
  };
};

interface KeyboardDragOptions<T> extends LiftOptions<T> {
  canDrag: boolean;
  columns: KanbanColumn<T>[];
  focusedCol: number;
  focusedCard: number;
  geometry: Geometry<T>;
  describeItem: DescribeItem<T>;
}

/** Keyboard lift and arrow moves; the overlay follows the target gap. */
const useKeyboardDrag = <T>({
  refs,
  state,
  board,
  announce,
  canDrag,
  columns,
  focusedCol,
  focusedCard,
  geometry,
  describeItem,
}: KeyboardDragOptions<T>) => {
  const { dragRef, columnHandles } = refs;
  const { setDrag, setSettle } = state;
  const { gapRectInBoard } = geometry;

  const keyboardOverlayPos = useCallback(
    (session: DragSession<T>): Point | undefined =>
      gapRectInBoard(session.target.columnId, session.target.index, session) ?? undefined,
    [gapRectInBoard],
  );

  const liftFocusedCard = useCallback(() => {
    if (!canDrag || dragRef.current) {
      return false;
    }
    const session = keyboardLiftSession({
      columns,
      board,
      focusedCol,
      focusedCard,
      handles: columnHandles.current,
      describeItem,
    });
    if (!session) {
      return false;
    }
    session.keyboardPos = keyboardOverlayPos(session);
    setSettle(null);
    setDrag(session);
    dragRef.current = session;
    announce(describeDragState('lift', session, board, session.itemLabel));
    return true;
  }, [
    announce,
    board,
    canDrag,
    columnHandles,
    columns,
    describeItem,
    dragRef,
    focusedCard,
    focusedCol,
    keyboardOverlayPos,
    setDrag,
    setSettle,
  ]);

  const moveKeyboardDrag = useCallback(
    (direction: KanbanMoveDirection) => {
      const session = activeKeyboardSession(dragRef.current);
      if (!session) {
        return false;
      }
      const next = keyboardMove(session, board, direction);
      // Boundary no-op still swallows the key.
      if (next === session) {
        return true;
      }
      const updated: DragSession<T> = { ...session, target: next.target };
      columnHandles.current.get(next.target.columnId)?.scrollToIndex(next.target.index);
      updated.keyboardPos = keyboardOverlayPos(updated);
      setDrag(updated);
      dragRef.current = updated;
      announce(describeDragState('move', updated, board, updated.itemLabel));
      // Recompute after the virtualizer applies the scroll so the overlay
      // lands on the final gap rect.
      requestAnimationFrame(() => {
        const current = activeKeyboardSession(dragRef.current);
        const pos = current && keyboardOverlayPos(current);
        if (current && pos) {
          const moved = { ...current, keyboardPos: pos };
          setDrag(moved);
          dragRef.current = moved;
        }
      });
      return true;
    },
    [announce, board, columnHandles, dragRef, keyboardOverlayPos, setDrag],
  );

  return { liftFocusedCard, moveKeyboardDrag };
};

// ── Orchestrator ──────────────────────────────────────────────

export interface KanbanDragOptions<T>
  extends
    Pick<KanbanBaseProps<T>, 'columns' | 'onCardMove' | 'onCardReorder'>,
    Pick<KanbanBaseProps<T>, 'getItemKey' | 'getItemLabel'> {
  estimateSize: number;
  focusedCol: number;
  focusedCard: number;
  t: TranslateFn;
}

/** All of the board's drag machinery: pointer + keyboard sessions, auto-scroll, drop / settle and announcements. */
export const useKanbanDrag = <T>(options: KanbanDragOptions<T>) => {
  const { columns, onCardMove, onCardReorder, estimateSize, focusedCol, focusedCard, t } = options;
  const refs = useBoardRefs<T>();
  const state = useDragState<T>(refs.dragRef);
  const { setAnnouncement, settle, clearSettle } = state;
  const { sessionCleanupRef, containerRef } = refs;
  const canDrag = onCardMove !== undefined || onCardReorder !== undefined;
  const board = useMemo(() => kanbanBoardSnapshot(columns), [columns]);
  const geometry = useBoardGeometry(refs, estimateSize);
  const describeItem = useDescribeItem({ getItemKey: options.getItemKey, getItemLabel: options.getItemLabel, t });

  const announce = useCallback(
    (a: KanbanAnnouncement) => {
      setAnnouncement(kanbanAnnouncementText(t, a));
    },
    [setAnnouncement, t],
  );

  useEffect(() => () => sessionCleanupRef.current?.(), [sessionCleanupRef]);
  useSettleWatch(settle !== null, clearSettle, containerRef, '[data-kanban-overlay]');

  const { startAutoScroll, endDrag } = useDropAndAutoScroll({
    refs,
    state,
    geometry,
    board,
    announce,
    onCardMove,
    onCardReorder,
  });
  const lift = { refs, state, board, announce, getItemKey: options.getItemKey, getItemLabel: options.getItemLabel, t };
  const handleCardPointerDown = usePointerDrag({
    ...lift,
    canDrag,
    geometry,
    describeItem,
    startAutoScroll,
    endDrag,
  });
  const keyboard = useKeyboardDrag({ ...lift, canDrag, columns, focusedCol, focusedCard, geometry, describeItem });

  return {
    canDrag,
    refs,
    state,
    registerColumn: geometry.registerColumn,
    handleCardPointerDown,
    endDrag,
    ...keyboard,
  };
};
