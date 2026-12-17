import { useCallback, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import { findDayKeyAtPoint, measureDayLayouts, nativePagePoint, nativePagePointOrOrigin } from './calendar-shared';
import type { CalendarDayLayout, CalendarEvent, DragGhostState, MeasurableDayNode } from './calendar-shared';
import { DRAG_THRESHOLD_PX, useNativeSessionApi } from './web-pointer-session';

type Setter<T> = Dispatch<SetStateAction<T>>;

interface NativeResponderEvent {
  nativeEvent?: { pageX?: number; pageY?: number };
}

interface NativeSession {
  event: CalendarEvent;
  startX: number;
  startY: number;
  dragging: boolean;
  layouts: CalendarDayLayout[];
}

export interface NativeDragOptions {
  enabled: boolean;
  dayRefs: { readonly current: Map<string, MeasurableDayNode> };
  containerOffsetRef: { readonly current: { x: number; y: number } };
  refreshContainerOffset: () => void;
  suppressNextClick: () => void;
  commitMoveToKey: (event: CalendarEvent, key: string | null) => void;
  onEventClick: ((event: CalendarEvent) => void) | undefined;
  setScrollLocked: Setter<boolean>;
  setDragGhost: Setter<DragGhostState | null>;
  setDropTargetKey: Setter<string | null>;
  setDraggingEventId: Setter<string | null>;
}

/**
 * Native drag (best-effort responder path, day granularity): the grant /
 * move / release / terminate handlers an event chip spreads on.
 */
export const useNativeDrag = ({
  enabled,
  dayRefs,
  containerOffsetRef,
  refreshContainerOffset,
  suppressNextClick,
  commitMoveToKey,
  onEventClick,
  setScrollLocked,
  setDragGhost,
  setDropTargetKey,
  setDraggingEventId,
}: NativeDragOptions) => {
  const sessionRef = useRef<NativeSession | null>(null);

  const end = useCallback(
    (point?: { x: number; y: number }) => {
      const session = sessionRef.current;
      sessionRef.current = null;
      setScrollLocked(false);
      setDragGhost(null);
      setDropTargetKey(null);
      setDraggingEventId(null);
      if (!session?.dragging) {
        return;
      }
      suppressNextClick();
      if (!point) {
        return;
      }
      // Remeasure on release — layouts can be stale if anything shifted.
      measureDayLayouts(dayRefs.current, (layouts) => {
        const key =
          findDayKeyAtPoint(point.x, point.y, layouts) ?? findDayKeyAtPoint(point.x, point.y, session.layouts);
        commitMoveToKey(session.event, key);
      });
    },
    [commitMoveToKey, suppressNextClick, dayRefs, setScrollLocked, setDragGhost, setDropTargetKey, setDraggingEventId],
  );

  const grant = useCallback(
    (event: CalendarEvent, e: NativeResponderEvent) => {
      if (!enabled) {
        return;
      }
      const { x, y } = nativePagePointOrOrigin(e);
      sessionRef.current = { event, startX: x, startY: y, dragging: false, layouts: [] };
    },
    [enabled],
  );

  /** Crossing the drag threshold lifts the chip; false while the finger is still within it. */
  const lift = useCallback(
    (session: NativeSession, x: number, y: number): boolean => {
      if (Math.hypot(x - session.startX, y - session.startY) < DRAG_THRESHOLD_PX) {
        return false;
      }
      session.dragging = true;
      setScrollLocked(true);
      setDraggingEventId(session.event.id);
      refreshContainerOffset();
      measureDayLayouts(dayRefs.current, (layouts) => {
        if (sessionRef.current) {
          sessionRef.current.layouts = layouts;
        }
      });
      return true;
    },
    [dayRefs, refreshContainerOffset, setScrollLocked, setDraggingEventId],
  );

  const move = useCallback(
    (e: NativeResponderEvent) => {
      const session = sessionRef.current;
      const { x, y } = nativePagePointOrOrigin(e);
      if (!session || !(session.dragging || lift(session, x, y))) {
        return;
      }
      setDragGhost({
        event: session.event,
        x: x - containerOffsetRef.current.x + 12,
        y: y - containerOffsetRef.current.y + 12,
      });
      setDropTargetKey(findDayKeyAtPoint(x, y, session.layouts));
    },
    [lift, containerOffsetRef, setDragGhost, setDropTargetKey],
  );

  const release = useCallback(
    (e: NativeResponderEvent) => {
      const session = sessionRef.current;
      if (!session) {
        return;
      }
      if (!session.dragging) {
        // Treat as a tap — responders steal onPress when drag is enabled.
        sessionRef.current = null;
        onEventClick?.(session.event);
        return;
      }
      end(nativePagePoint(e));
    },
    [end, onEventClick],
  );

  const terminate = useCallback(() => {
    end();
  }, [end]);

  return useNativeSessionApi(sessionRef, { grant, move, release, terminate });
};
