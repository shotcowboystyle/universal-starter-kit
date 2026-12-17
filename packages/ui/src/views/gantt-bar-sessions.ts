import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import type { GestureResponderEvent } from 'react-native';

import { withInterp } from '../shared/t';

import { holdClickSuppressionUntilRelease } from './dom-interop';
import type { DragHandlerProps } from './drag-handlers';
import {
  clampResizeDayDelta,
  dxToDayDelta,
  formatSpanLabel,
  resizeSpanByDays,
  shiftSpanByDays,
  spanInclusiveDays,
} from './gantt-math';
import type { GanttResizeEdge, GanttSpan } from './gantt-math';
import { boundedSpan } from './gantt-types';
import type { DragPreview, GanttItemMoveRange, GanttSpanRef, GanttTask, ResizePreview } from './gantt-types';
import { TOUCH_LONG_PRESS_MS, TOUCH_SLOP_PX, startWebPointerSession, useNativeSessionApi } from './web-pointer-session';

type MoveHandler = (task: GanttTask, range: GanttItemMoveRange, span?: GanttSpanRef) => void;

interface NativePageEvent {
  nativeEvent?: { pageX?: number };
}

const pageXOf = (e: NativePageEvent): number => e.nativeEvent?.pageX ?? 0;

interface PrimaryPress {
  button?: number;
  clientX: number;
  clientY: number;
  pointerType?: string;
  stopPropagation?: () => void;
}

interface NativeBarSession {
  task: GanttTask;
  ref: GanttSpanRef;
  span: GanttSpan;
  startX: number;
  dragging: boolean;
  liftTimer: ReturnType<typeof setTimeout> | null;
}

const clearLiftTimer = (session: NativeBarSession | null) => {
  if (session?.liftTimer != null) {
    clearTimeout(session.liftTimer);
  }
};

export interface BarSessionOptions {
  pxPerDay: number;
  /** +1 in LTR, -1 in RTL: converts physical pointer travel to a logical day delta. */
  dirSignRef: RefObject<number>;
  /** Shared with the marker session: starting one ends the other. */
  dragCleanupRef: RefObject<(() => void) | null>;
  webDragEnabled: boolean;
  nativeDragEnabled: boolean;
  onItemMove: MoveHandler | undefined;
  onItemPress: ((task: GanttTask) => void) | undefined;
  setAnnouncement: (text: string) => void;
  t: (text: string) => string;
}

/** Move-drag state and commit: the day delta a drag lands on is applied by `onItemMove`. */
const useBarCommit = (onItemMove: MoveHandler | undefined) => {
  const suppressClickRef = useRef(false);

  const suppressNextClick = useCallback(() => {
    suppressClickRef.current = true;
    setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
  }, []);

  const commitDrag = useCallback(
    (task: GanttTask, ref: GanttSpanRef, span: GanttSpan, dayDelta: number) => {
      if (dayDelta !== 0) {
        onItemMove?.(task, shiftSpanByDays(span, dayDelta), ref);
      }
    },
    [onItemMove],
  );

  return { suppressClickRef, suppressNextClick, commitDrag };
};

/**
 * Gate for a web press that starts a drag or resize session: needs web drag
 * enabled, a bounded span and the primary button. Claims the press (a handle
 * press must not also start a whole-bar move) and ends any running session.
 */
const claimPrimaryPress = (
  enabled: boolean,
  cleanupRef: BarSessionOptions['dragCleanupRef'],
  ref: GanttSpanRef,
  e: PrimaryPress,
): GanttSpan | null => {
  const span = enabled ? boundedSpan(ref) : null;
  if (!span || (e.button !== undefined && e.button !== 0)) {
    return null;
  }
  e.stopPropagation?.();
  cleanupRef.current?.();
  return span;
};

/** Web: window-level pointer session with travel threshold (mouse/pen) or long-press (touch) activation and Escape cancellation. */
const useWebBarDrag = ({
  options: { pxPerDay, dirSignRef, dragCleanupRef, webDragEnabled },
  suppressClickRef,
  suppressNextClick,
  commitDrag,
  setDrag,
}: {
  options: BarSessionOptions;
  suppressClickRef: RefObject<boolean>;
  suppressNextClick: () => void;
  commitDrag: (task: GanttTask, ref: GanttSpanRef, span: GanttSpan, dayDelta: number) => void;
  setDrag: (drag: DragPreview | null) => void;
}) =>
  useCallback(
    (task: GanttTask, ref: GanttSpanRef, e: PrimaryPress) => {
      const span = claimPrimaryPress(webDragEnabled, dragCleanupRef, ref, e);
      if (!span) {
        return;
      }

      const startX = e.clientX;
      // Pointer dx is physical; the day delta is logical (inverts under RTL).
      const toDayDelta = (dx: number) => dirSignRef.current * dxToDayDelta(dx, pxPerDay);
      const preview = (x: number) => {
        const dx = x - startX;
        setDrag({ key: ref.key, dx, dayDelta: toDayDelta(dx) });
      };

      dragCleanupRef.current = startWebPointerSession({
        pointerType: e.pointerType,
        startX,
        startY: e.clientY,
        onActivate: (pt) => {
          preview(pt.x);
        },
        onMove: (pt) => {
          preview(pt.x);
        },
        onCommit: (pt) => {
          suppressNextClick();
          commitDrag(task, ref, span, toDayDelta(pt.x - startX));
        },
        // The pointer is still down, so the trailing click stays suppressed.
        onCancel: () => {
          holdClickSuppressionUntilRelease(suppressClickRef);
        },
        onSettled: () => {
          setDrag(null);
          dragCleanupRef.current = null;
        },
      });
    },
    [webDragEnabled, dragCleanupRef, dirSignRef, pxPerDay, setDrag, suppressNextClick, commitDrag, suppressClickRef],
  );

/**
 * Native: responder-based horizontal drag. The move is a pure dx→dayDelta
 * mapping (no hit-testing needed), so this is a full best-effort path —
 * scroll locks once the drag activates.
 */
const useNativeBarDrag = ({
  options: { pxPerDay, dirSignRef, nativeDragEnabled, onItemPress },
  commitDrag,
  setDrag,
}: {
  options: BarSessionOptions;
  commitDrag: (task: GanttTask, ref: GanttSpanRef, span: GanttSpan, dayDelta: number) => void;
  setDrag: (drag: DragPreview | null) => void;
}) => {
  const sessionRef = useRef<NativeBarSession | null>(null);

  /** The long-press elapsed: arm the drag and lock scroll. */
  const lift = useCallback(
    (session: NativeBarSession) => {
      session.liftTimer = null;
      if (sessionRef.current !== session) {
        return;
      }
      session.dragging = true;
      setDrag({ key: session.ref.key, dx: 0, dayDelta: 0 });
    },
    [setDrag],
  );

  // Long-press lift (Kanban/Calendar parity): a stationary hold arms the
  // drag and locks scroll BEFORE any movement, because on iOS the
  // ScrollView's pan gesture is recognized natively and would win any
  // move-threshold race against the JS responder system.
  const grant = useCallback(
    (task: GanttTask, ref: GanttSpanRef, e: NativePageEvent) => {
      const span = nativeDragEnabled ? boundedSpan(ref) : null;
      if (!span) {
        return;
      }
      const session: NativeBarSession = { task, ref, span, startX: pageXOf(e), dragging: false, liftTimer: null };
      session.liftTimer = setTimeout(() => {
        lift(session);
      }, TOUCH_LONG_PRESS_MS);
      sessionRef.current = session;
    },
    [nativeDragEnabled, lift],
  );

  const move = useCallback(
    (e: NativePageEvent) => {
      const session = sessionRef.current;
      if (!session) {
        return;
      }
      const dx = pageXOf(e) - session.startX;
      if (session.dragging) {
        setDrag({ key: session.ref.key, dx, dayDelta: dirSignRef.current * dxToDayDelta(dx, pxPerDay) });
        return;
      }
      // Pre-lift movement = scroll intent: cancel the pending lift and yield
      // (the termination request then returns true, freeing the ScrollView).
      if (Math.abs(dx) >= TOUCH_SLOP_PX) {
        clearLiftTimer(session);
        sessionRef.current = null;
      }
    },
    [setDrag, dirSignRef, pxPerDay],
  );

  const release = useCallback(
    (e: NativePageEvent) => {
      const session = sessionRef.current;
      sessionRef.current = null;
      if (!session) {
        return;
      }
      clearLiftTimer(session);
      if (!session.dragging) {
        // Treat as a tap — responders steal onPress when drag is enabled.
        onItemPress?.(session.task);
        return;
      }
      setDrag(null);
      commitDrag(
        session.task,
        session.ref,
        session.span,
        dirSignRef.current * dxToDayDelta(pageXOf(e) - session.startX, pxPerDay),
      );
    },
    [onItemPress, pxPerDay, commitDrag, setDrag, dirSignRef],
  );

  const terminate = useCallback(() => {
    clearLiftTimer(sessionRef.current);
    sessionRef.current = null;
    setDrag(null);
  }, [setDrag]);

  return useNativeSessionApi(sessionRef, { grant, move, release, terminate });
};

/**
 * Web edge-resize session: same activation threshold, Escape-cancel, and
 * snapped-preview semantics as the move drag (the live edge tracks
 * the pointer 1:1, the preview shows the whole-day commit). Native resize
 * is deferred (handles render on web only).
 */
const useBarResize = ({
  options: { pxPerDay, dirSignRef, dragCleanupRef, webDragEnabled, onItemMove },
  suppressClickRef,
  suppressNextClick,
  setResize,
}: {
  options: BarSessionOptions;
  suppressClickRef: RefObject<boolean>;
  suppressNextClick: () => void;
  setResize: (resize: ResizePreview | null) => void;
}) =>
  useCallback(
    (task: GanttTask, ref: GanttSpanRef, edge: GanttResizeEdge, e: PrimaryPress) => {
      const span = claimPrimaryPress(webDragEnabled, dragCleanupRef, ref, e);
      if (!span) {
        return;
      }

      const maxShrinkPx = (spanInclusiveDays(span) - 1) * pxPerDay;
      const startX = e.clientX;
      const sign = dirSignRef.current;
      const clampLogicalDx = (dx: number) => {
        const logicalDx = dx * sign;
        return edge === 'start' ? Math.min(logicalDx, maxShrinkPx) : Math.max(logicalDx, -maxShrinkPx);
      };
      const toDayDelta = (dx: number) => clampResizeDayDelta(span, edge, dxToDayDelta(clampLogicalDx(dx), pxPerDay));

      dragCleanupRef.current = startWebPointerSession({
        startX,
        startY: e.clientY,
        onMove: (pt) => {
          const dx = pt.x - startX;
          setResize({ key: ref.key, edge, logicalDx: clampLogicalDx(dx), dayDelta: toDayDelta(dx) });
        },
        onCommit: (pt) => {
          const dayDelta = toDayDelta(pt.x - startX);
          suppressNextClick();
          if (dayDelta !== 0) {
            onItemMove?.(task, resizeSpanByDays(span, edge, dayDelta), ref);
          }
        },
        onCancel: () => {
          holdClickSuppressionUntilRelease(suppressClickRef);
        },
        onSettled: () => {
          setResize(null);
          dragCleanupRef.current = null;
        },
      });
    },
    [webDragEnabled, dragCleanupRef, dirSignRef, pxPerDay, onItemMove, suppressNextClick, suppressClickRef, setResize],
  );

/** Keyboard rescheduling of a focused bar: arrows move it one day, Shift+arrow a week. */
const useBarKeyboardMove = ({ dirSignRef, onItemMove, setAnnouncement, t }: BarSessionOptions) =>
  useCallback(
    (task: GanttTask, ref: GanttSpanRef, key: 'ArrowLeft' | 'ArrowRight', shiftKey: boolean) => {
      const span = boundedSpan(ref);
      if (!span) {
        return;
      }
      const physical = key === 'ArrowRight' ? 1 : -1;
      // Physical arrow direction maps to a logical day delta (inverts in RTL).
      const dayDelta = physical * dirSignRef.current * (shiftKey ? 7 : 1);
      const next = shiftSpanByDays(span, dayDelta);
      onItemMove?.(task, next, ref);
      setAnnouncement(
        withInterp(t('{{title}} moved to {{range}}'), {
          title: ref.span.title ?? task.title,
          range: formatSpanLabel(next),
        }),
      );
    },
    [dirSignRef, onItemMove, setAnnouncement, t],
  );

/**
 * Bar drag / resize sessions (web pointer + native responder) and the live
 * preview state they drive. Open-ended spans never start a session.
 */
export const useGanttBarSessions = (options: BarSessionOptions) => {
  const { dragCleanupRef, webDragEnabled, nativeDragEnabled } = options;
  const [drag, setDrag] = useState<DragPreview | null>(null);
  const [resize, setResize] = useState<ResizePreview | null>(null);
  // Set after a drag ends so the trailing click doesn't fire onItemPress.
  const { suppressClickRef, suppressNextClick, commitDrag } = useBarCommit(options.onItemMove);

  useEffect(() => () => dragCleanupRef.current?.(), [dragCleanupRef]);

  const handleBarPointerDown = useWebBarDrag({ options, suppressClickRef, suppressNextClick, commitDrag, setDrag });
  const native = useNativeBarDrag({ options, commitDrag, setDrag });
  const handleResizePointerDown = useBarResize({ options, suppressClickRef, suppressNextClick, setResize });
  const handleBarKeyboardMove = useBarKeyboardMove(options);

  const getBarDragProps = useCallback(
    (task: GanttTask, ref: GanttSpanRef): DragHandlerProps => {
      // An open-ended span has no second edge to hold a duration against, so
      // it gets no session at all rather than a drag that invents one.
      if (!boundedSpan(ref)) {
        return {};
      }
      if (webDragEnabled) {
        return {
          onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
            handleBarPointerDown(task, ref, e);
          },
        };
      }
      if (!nativeDragEnabled) {
        return {};
      }
      return {
        // Claim the touch so moves continue outside the bar (ScrollView-safe once dragging).
        onStartShouldSetResponder: () => true,
        onMoveShouldSetResponder: () => true,
        onResponderTerminationRequest: () => !native.isDragging(),
        onResponderGrant: (e: GestureResponderEvent) => {
          native.grant(task, ref, e);
        },
        onResponderMove: native.move,
        onResponderRelease: native.release,
        onResponderTerminate: native.terminate,
      };
    },
    [webDragEnabled, nativeDragEnabled, handleBarPointerDown, native],
  );

  return { drag, resize, suppressClickRef, getBarDragProps, handleResizePointerDown, handleBarKeyboardMove };
};
