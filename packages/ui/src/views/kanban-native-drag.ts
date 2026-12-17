import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type {
  GestureResponderEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView as RNScrollView,
} from 'react-native';
import { AccessibilityInfo, Animated } from 'react-native';
import type { TamaguiElement } from 'tamagui';

import { useTranslation } from '../shared/i18n';

import { describeCancel, describeDragState, resolveDrop, TOUCH_LONG_PRESS_MS } from './kanban-dnd';
import type { KanbanAnnouncement, KanbanDragPhase } from './kanban-dnd';
import type { CardDragProps } from './kanban-native-column';
import {
  boardEdgeVelocity,
  ghostPosition,
  ghostSpringParams,
  gapOrigin,
  gestureMove,
  liftSession,
  nativeDropTarget,
  nextScrollOffset,
  releaseAction,
  scrollListAtEdge,
  settleSession,
  springParams,
  withTarget,
} from './kanban-native-math';
import type {
  CardGesture,
  NativeColumnHandle,
  NativeDragSession,
  Point,
  Rect,
  SpringToken,
} from './kanban-native-math';
import { canEmitDrop, emitKanbanDrop, kanbanBoardSnapshot, runFrameLoop, useAutoScrollStop } from './kanban-shared';
import type { KanbanBaseProps, KanbanColumn } from './kanban-shared';

type TranslateFn = ReturnType<typeof useTranslation>['t'];

const announcementText = (t: TranslateFn, a: KanbanAnnouncement): string => {
  if (a.type === 'cancel') {
    return t('Movement cancelled. {{card}} returned to {{column}}.', a);
  }
  if (a.type === 'lift') {
    return t('Lifted {{card}} in {{column}}, position {{position}} of {{count}}.', a);
  }
  if (a.type === 'move') {
    return t('Moved {{card}} to {{column}}, position {{position}} of {{count}}.', a);
  }
  return t('Dropped {{card}} in {{column}}, position {{position}} of {{count}}.', a);
};

type NativeDragPhase = KanbanDragPhase | 'cancel';

interface HasMeasureInWindow {
  measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) => void;
}

type Measurable = TamaguiElement | RNScrollView | null;

/** Native host nodes expose `measureInWindow`; DOM nodes and null do not. */
const canMeasureInWindow = (node: Measurable): node is Measurable & HasMeasureInWindow =>
  node != null && typeof node === 'object' && 'measureInWindow' in node;

const measureNode = (node: Measurable, apply: (x: number, y: number, width: number, height: number) => void) => {
  if (canMeasureInWindow(node)) {
    node.measureInWindow(apply);
  }
};

type BoardLayout = Pick<Rect, 'x' | 'y' | 'width'>;
type SetDrag<T> = Dispatch<SetStateAction<NativeDragSession<T> | null>>;

// ── Refs ────────────────────────────────────────────────────

/** The nodes, offsets and gesture bookkeeping the drag hooks share. */
const useNativeRefs = <T>() => ({
  dragStateRef: useRef<NativeDragSession<T> | null>(null),
  columnHandles: useRef(new Map<string, NativeColumnHandle<T>>()),
  containerNodeRef: useRef<TamaguiElement | null>(null),
  containerOffsetRef: useRef<Point>({ x: 0, y: 0 }),
  boardScrollRef: useRef<RNScrollView>(null),
  boardScrollXRef: useRef(0),
  boardLayoutRef: useRef<BoardLayout | null>(null),
  fingerRef: useRef<Point>({ x: 0, y: 0 }),
  suppressTapRef: useRef(false),
  gestureRef: useRef<CardGesture<T> | null>(null),
});

type NativeRefs<T> = ReturnType<typeof useNativeRefs<T>>;

/** The drag session, mirrored into a ref so responders see the committed state in the same render pass. */
const useDragState = <T>(dragStateRef: RefObject<NativeDragSession<T> | null>) => {
  const [drag, setDrag] = useState<NativeDragSession<T> | null>(null);
  // oxlint-disable-next-line react/refs -- latest-value ref: responders must see the committed drag state in the same render pass, never one commit behind
  dragStateRef.current = drag;
  return [drag, setDrag] as const;
};

// ── Ghost animation ─────────────────────────────────────────

/** Ghost transforms (translate/scale/rotate only — native-driver safe) and their springs. */
const useGhost = (springToken: SpringToken | null) => {
  // oxlint-disable-next-line react/hook-use-state -- the Animated value is created once and never replaced, so there is deliberately no setter
  const [ghostPos] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  // oxlint-disable-next-line react/hook-use-state -- the Animated value is created once and never replaced, so there is deliberately no setter
  const [liftValue] = useState(() => new Animated.Value(0));

  const liftIn = useCallback(() => {
    if (springToken) {
      Animated.spring(liftValue, { toValue: 1, useNativeDriver: true, ...springParams(springToken) }).start();
    } else {
      liftValue.setValue(1);
    }
  }, [liftValue, springToken]);

  /** Settle leap tweens with the canonical spring vocabulary; animation=none lands instantly (Axiom 3). */
  const settleTo = useCallback(
    (dest: Point | null, onDone: () => void) => {
      if (dest && springToken) {
        // Animated.spring provides the completion callback Tamagui lacks.
        Animated.parallel([
          Animated.spring(ghostPos, { toValue: dest, useNativeDriver: true, ...ghostSpringParams(springToken) }),
          Animated.spring(liftValue, { toValue: 0, useNativeDriver: true, ...springParams(springToken) }),
        ]).start(onDone);
        return;
      }
      if (dest) {
        ghostPos.setValue(dest);
      }
      onDone();
    },
    [ghostPos, liftValue, springToken],
  );

  return useMemo(() => ({ ghostPos, liftValue, liftIn, settleTo }), [ghostPos, liftValue, liftIn, settleTo]);
};

type Ghost = ReturnType<typeof useGhost>;

// ── Geometry ────────────────────────────────────────────────

const useNativeGeometry = <T>(refs: NativeRefs<T>, columns: KanbanColumn<T>[]) => {
  const { columnHandles, containerNodeRef, containerOffsetRef, boardScrollRef, boardLayoutRef } = refs;

  const getHandle = useCallback(
    (columnId: string): NativeColumnHandle<T> => {
      const existing = columnHandles.current.get(columnId);
      if (existing) {
        return existing;
      }
      const handle: NativeColumnHandle<T> = { node: null, list: null, scrollOffset: 0, layout: null };
      columnHandles.current.set(columnId, handle);
      return handle;
    },
    [columnHandles],
  );

  const measureLayouts = useCallback(() => {
    measureNode(containerNodeRef.current, (x, y) => {
      containerOffsetRef.current = { x, y };
    });
    for (const [, handle] of columnHandles.current) {
      measureNode(handle.node, (x, y, width, height) => {
        handle.layout = { x, y, width, height };
      });
    }
    measureNode(boardScrollRef.current, (x, y, width) => {
      boardLayoutRef.current = { x, y, width };
    });
  }, [boardLayoutRef, boardScrollRef, columnHandles, containerNodeRef, containerOffsetRef]);

  const columnsById = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns]);

  const hitTest = useCallback(
    (pageX: number, pageY: number, session: NativeDragSession<T>) => {
      const probes = [...columnHandles.current].flatMap(([columnId, handle]) => {
        const column = columnsById.get(columnId);
        return column
          ? [{ columnId, layout: handle.layout, scrollOffset: handle.scrollOffset, itemCount: column.items.length }]
          : [];
      });
      return nativeDropTarget(probes, pageX, pageY, session);
    },
    [columnHandles, columnsById],
  );

  /** Container-relative position of the gap slot for settle destinations. */
  const gapPositionInContainer = useCallback(
    (session: NativeDragSession<T>): Point | null => {
      const handle = columnHandles.current.get(session.target.columnId);
      const column = columnsById.get(session.target.columnId);
      return handle && column
        ? gapOrigin(session, handle.layout, handle.scrollOffset, column.items.length, containerOffsetRef.current)
        : null;
    },
    [columnHandles, columnsById, containerOffsetRef],
  );

  return { getHandle, measureLayouts, hitTest, gapPositionInContainer };
};

type Geometry<T> = ReturnType<typeof useNativeGeometry<T>>;

// ── Auto-scroll ─────────────────────────────────────────────

/** Scrolls the board near its left/right edge; true when it moved. */
const scrollBoardAtEdge = <T>(
  {
    boardLayoutRef,
    boardScrollRef,
    boardScrollXRef,
  }: Pick<NativeRefs<T>, 'boardLayoutRef' | 'boardScrollRef' | 'boardScrollXRef'>,
  x: number,
  onScrolled: () => void,
): boolean => {
  const vx = boardEdgeVelocity(boardLayoutRef.current, x);
  if (boardScrollRef.current === null || vx === 0) {
    return false;
  }
  boardScrollXRef.current = nextScrollOffset(boardScrollXRef.current, vx);
  boardScrollRef.current.scrollTo?.({ x: boardScrollXRef.current, animated: false });
  onScrolled();
  return true;
};

interface AutoScrollOptions<T> {
  refs: NativeRefs<T>;
  geometry: Geometry<T>;
  setDrag: SetDrag<T>;
}

/** Auto-scroll while a drag hovers an edge (velocity ramps with proximity). */
const useNativeAutoScroll = <T>({ refs, geometry, setDrag }: AutoScrollOptions<T>) => {
  const { dragStateRef, columnHandles, fingerRef, boardLayoutRef, boardScrollRef, boardScrollXRef } = refs;
  const { hitTest, measureLayouts } = geometry;
  const { autoScrollRafRef, stopAutoScroll } = useAutoScrollStop();

  const startAutoScroll = useCallback(() => {
    stopAutoScroll();
    runFrameLoop(autoScrollRafRef, () => {
      const session = dragStateRef.current;
      if (!session || session.settling) {
        return false;
      }
      const { x, y } = fingerRef.current;
      // Column window positions shift when the board scrolls, hence the re-measure. Both edges scroll every frame.
      const moves = [
        scrollListAtEdge(columnHandles.current.get(session.target.columnId), y),
        scrollBoardAtEdge({ boardLayoutRef, boardScrollRef, boardScrollXRef }, x, measureLayouts),
      ];
      if (moves.includes(true)) {
        const target = hitTest(x, y, session);
        setDrag((prev) => withTarget(prev, target));
      }
      return true;
    });
  }, [
    autoScrollRafRef,
    boardLayoutRef,
    boardScrollRef,
    boardScrollXRef,
    columnHandles,
    dragStateRef,
    fingerRef,
    hitTest,
    measureLayouts,
    setDrag,
    stopAutoScroll,
  ]);

  useEffect(
    () => () => {
      stopAutoScroll();
    },
    [stopAutoScroll],
  );

  return { startAutoScroll, stopAutoScroll };
};

// ── Announcements ───────────────────────────────────────────

interface AnnounceOptions<T> {
  columns: KanbanColumn<T>[];
  getItemLabel: KanbanBaseProps<T>['getItemLabel'];
}

const useNativeAnnounce = <T>({ columns, getItemLabel }: AnnounceOptions<T>) => {
  const { t } = useTranslation();
  const board = useMemo(() => kanbanBoardSnapshot(columns), [columns]);

  const announce = useCallback(
    (
      type: NativeDragPhase,
      session: Pick<NativeDragSession<T>, 'sourceColumnId' | 'sourceIndex' | 'target'>,
      label: string,
    ) => {
      const a =
        type === 'cancel' ? describeCancel(session, board, label) : describeDragState(type, session, board, label);
      AccessibilityInfo.announceForAccessibility?.(announcementText(t, a));
    },
    [board, t],
  );

  const labelOf = useCallback((item: T): string => getItemLabel?.(item) ?? t('Card'), [getItemLabel, t]);

  return { announce, labelOf };
};

type Announce<T> = ReturnType<typeof useNativeAnnounce<T>>['announce'];

// ── Drop / cancel ───────────────────────────────────────────

interface FinishOptions<T> extends Pick<KanbanBaseProps<T>, 'onCardMove' | 'onCardReorder'> {
  refs: NativeRefs<T>;
  setDrag: SetDrag<T>;
  geometry: Geometry<T>;
  ghost: Ghost;
  announce: Announce<T>;
  stopAutoScroll: () => void;
}

const useNativeFinish = <T>({
  refs,
  setDrag,
  geometry,
  ghost,
  announce,
  stopAutoScroll,
  onCardMove,
  onCardReorder,
}: FinishOptions<T>) => {
  const { dragStateRef } = refs;
  const { gapPositionInContainer } = geometry;

  return useCallback(
    (commit: boolean) => {
      const session = dragStateRef.current;
      if (!session || session.settling) {
        return;
      }
      stopAutoScroll();
      const resolved = resolveDrop(session);
      const canCommit = commit && canEmitDrop(resolved, { onCardMove, onCardReorder });
      const settling = settleSession(session, canCommit);
      const complete = () => {
        setDrag(null);
        dragStateRef.current = null;
        ghost.liftValue.setValue(0);
        if (canCommit) {
          announce('drop', settling, session.itemLabel);
          emitKanbanDrop(session.item, resolved, { onCardMove, onCardReorder });
        } else {
          announce('cancel', settling, session.itemLabel);
        }
      };
      const dest = gapPositionInContainer(settling);
      setDrag(settling);
      dragStateRef.current = settling;
      ghost.settleTo(dest, complete);
    },
    [announce, dragStateRef, gapPositionInContainer, ghost, onCardMove, onCardReorder, setDrag, stopAutoScroll],
  );
};

// ── Gesture handlers (responder system, Calendar pattern) ───

interface GestureOptions<T> {
  refs: NativeRefs<T>;
  setDrag: SetDrag<T>;
  geometry: Geometry<T>;
  ghost: Ghost;
  announce: Announce<T>;
  labelOf: (item: T) => string;
  startAutoScroll: () => void;
  columnWidth: number;
  estimateSize: number;
}

/** Long-press lift and 1:1 finger tracking. */
const useCardGesture = <T>({
  refs,
  setDrag,
  geometry,
  ghost,
  announce,
  labelOf,
  startAutoScroll,
  columnWidth,
  estimateSize,
}: GestureOptions<T>) => {
  const { dragStateRef, gestureRef, fingerRef, containerOffsetRef } = refs;
  const { measureLayouts, hitTest } = geometry;

  /** Clears the pending press (and its long-press timer), returning it. */
  const takeGesture = useCallback(() => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (gesture?.timer != null) {
      clearTimeout(gesture.timer);
    }
    return gesture;
  }, [gestureRef]);

  const liftCard = useCallback(() => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.lifted) {
      return;
    }
    gesture.lifted = true;
    measureLayouts();
    const session = liftSession(gesture, labelOf(gesture.item), estimateSize);
    ghost.ghostPos.setValue(ghostPosition(fingerRef.current, containerOffsetRef.current, columnWidth, estimateSize));
    ghost.liftIn();
    setDrag(session);
    dragStateRef.current = session;
    announce('lift', session, session.itemLabel);
    startAutoScroll();
  }, [
    announce,
    columnWidth,
    containerOffsetRef,
    dragStateRef,
    estimateSize,
    fingerRef,
    ghost,
    gestureRef,
    labelOf,
    measureLayouts,
    setDrag,
    startAutoScroll,
  ]);

  const beginPress = useCallback(
    (item: T, columnId: string, index: number, e: GestureResponderEvent) => {
      const { pageX, pageY } = e.nativeEvent;
      fingerRef.current = { x: pageX, y: pageY };
      gestureRef.current = {
        item,
        columnId,
        index,
        startX: pageX,
        startY: pageY,
        lifted: false,
        timer: setTimeout(liftCard, TOUCH_LONG_PRESS_MS),
      };
    },
    [fingerRef, gestureRef, liftCard],
  );

  const trackFinger = useCallback(
    (finger: Point) => {
      ghost.ghostPos.setValue(ghostPosition(finger, containerOffsetRef.current, columnWidth, estimateSize));
      const session = dragStateRef.current;
      if (session && !session.settling) {
        const target = hitTest(finger.x, finger.y, session);
        setDrag((prev) => withTarget(prev, target));
      }
    },
    [columnWidth, containerOffsetRef, dragStateRef, estimateSize, ghost, hitTest, setDrag],
  );

  const handleMove = useCallback(
    (e: GestureResponderEvent) => {
      const gesture = gestureRef.current;
      if (!gesture) {
        return;
      }
      const { pageX, pageY } = e.nativeEvent;
      fingerRef.current = { x: pageX, y: pageY };
      const move = gestureMove(gesture, pageX, pageY);
      // Finger moved before the hold elapsed — this is a scroll, not a drag.
      if (move === 'scroll') {
        takeGesture();
      }
      // 1:1 finger tracking — no tween while the finger carries the card.
      if (move === 'drag') {
        trackFinger(fingerRef.current);
      }
    },
    [fingerRef, gestureRef, takeGesture, trackFinger],
  );

  return { takeGesture, beginPress, handleMove };
};

interface RespondersOptions<T> extends Pick<KanbanBaseProps<T>, 'onCardSelect'> {
  refs: NativeRefs<T>;
  canDrag: boolean;
  finishDrag: (commit: boolean) => void;
  gesture: ReturnType<typeof useCardGesture<T>>;
}

/** Per-card responder props: press starts a gesture, release selects or drops, terminate cancels. */
const useCardResponders = <T>({ refs, canDrag, finishDrag, gesture, onCardSelect }: RespondersOptions<T>) => {
  const { gestureRef, suppressTapRef } = refs;
  const { takeGesture, beginPress, handleMove } = gesture;

  const handleRelease = useCallback(
    (item: T, columnId: string) => {
      const action = releaseAction(takeGesture(), suppressTapRef.current);
      // Responders steal onPress when drag is enabled — a short tap selects.
      if (action === 'select') {
        onCardSelect?.(item, columnId);
      }
      if (action === 'drop') {
        suppressTapRef.current = true;
        setTimeout(() => {
          suppressTapRef.current = false;
        }, 0);
        finishDrag(true);
      }
    },
    [finishDrag, onCardSelect, suppressTapRef, takeGesture],
  );

  const handleTerminate = useCallback(() => {
    if (takeGesture()?.lifted) {
      finishDrag(false);
    }
  }, [finishDrag, takeGesture]);

  return useCallback(
    (item: T, columnId: string, index: number): CardDragProps => {
      if (!canDrag) {
        return {};
      }
      return {
        onStartShouldSetResponder: () => true,
        onMoveShouldSetResponder: () => true,
        onResponderTerminationRequest: () => !gestureRef.current?.lifted,
        onResponderGrant: (e: GestureResponderEvent) => {
          beginPress(item, columnId, index, e);
        },
        onResponderMove: handleMove,
        onResponderRelease: () => {
          handleRelease(item, columnId);
        },
        onResponderTerminate: handleTerminate,
      };
    },
    [beginPress, canDrag, gestureRef, handleMove, handleRelease, handleTerminate],
  );
};

// ── Orchestrator ────────────────────────────────────────────

export interface NativeKanbanOptions<T>
  extends
    Pick<KanbanBaseProps<T>, 'columns' | 'onCardMove' | 'onCardReorder'>,
    Pick<KanbanBaseProps<T>, 'onCardSelect' | 'getItemLabel'> {
  springToken: SpringToken | null;
  columnWidth: number;
  estimateSize: number;
}

/** All of the native board's drag machinery: geometry, auto-scroll, long-press lift, ghost and settle. */
export const useNativeKanban = <T>(options: NativeKanbanOptions<T>) => {
  const { columns, onCardMove, onCardReorder, onCardSelect, getItemLabel, springToken, columnWidth, estimateSize } =
    options;
  const refs = useNativeRefs<T>();
  const [drag, setDrag] = useDragState(refs.dragStateRef);
  const canDrag = onCardMove !== undefined || onCardReorder !== undefined;

  const ghost = useGhost(springToken);
  const geometry = useNativeGeometry(refs, columns);
  const { announce, labelOf } = useNativeAnnounce({ columns, getItemLabel });
  const { startAutoScroll, stopAutoScroll } = useNativeAutoScroll({ refs, geometry, setDrag });
  const finishDrag = useNativeFinish({
    refs,
    setDrag,
    geometry,
    ghost,
    announce,
    stopAutoScroll,
    onCardMove,
    onCardReorder,
  });
  const gesture = useCardGesture({
    refs,
    setDrag,
    geometry,
    ghost,
    announce,
    labelOf,
    startAutoScroll,
    columnWidth,
    estimateSize,
  });
  const getCardDragProps = useCardResponders({ refs, canDrag, finishDrag, gesture, onCardSelect });

  const { containerNodeRef, boardScrollXRef } = refs;
  const handleContainerRef = useCallback(
    (node: TamaguiElement | null) => {
      containerNodeRef.current = node;
    },
    [containerNodeRef],
  );
  const handleBoardScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      boardScrollXRef.current = e.nativeEvent.contentOffset.x;
    },
    [boardScrollXRef],
  );

  return {
    drag,
    canDrag,
    boardScrollRef: refs.boardScrollRef,
    ghost,
    getHandle: geometry.getHandle,
    getCardDragProps,
    handleContainerRef,
    handleBoardScroll,
  };
};
