import { formatAbsoluteDate } from '@repo/theme';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { GestureResponderEvent } from 'react-native';
import { isWeb } from 'tamagui';

import { withInterp } from '../shared/t';

import type { DragHandlerProps } from './drag-handlers';
import { addDays, dxToDayDelta, startOfDay } from './gantt-math';
import { DRAG_THRESHOLD_PX } from './web-pointer-session';

export interface MarkerOptions {
  markerDate: Date | undefined;
  onMarkerDateChange: ((date: Date) => void) | undefined;
  enableMarkerDrag: boolean | undefined;
  hasDom: boolean;
  pxPerDay: number;
  dirSignRef: RefObject<number>;
  /** Shared with the bar sessions: starting one ends the other. */
  dragCleanupRef: RefObject<(() => void) | null>;
  setAnnouncement: (text: string) => void;
  t: (text: string) => string;
}

/**
 * Whole-day emission from the grant date: every emitted date is the date the
 * scrub STARTED from plus a delta, never the last emitted one — otherwise a
 * controlled caller that applies each scrub would compound its own updates.
 */
const useMarkerEmit = (onMarkerDateChange: MarkerOptions['onMarkerDateChange'], markerDate: Date | undefined) => {
  const grantRef = useRef<Date | null>(null);
  const emittedRef = useRef<number | null>(null);

  /** Emit a whole-day offset from the grant date, once per day crossed. */
  const emit = useCallback(
    (dayDelta: number) => {
      const base = grantRef.current;
      if (!base) {
        return;
      }
      const next = addDays(base, dayDelta);
      if (emittedRef.current === next.getTime()) {
        return;
      }
      emittedRef.current = next.getTime();
      onMarkerDateChange?.(next);
    },
    [onMarkerDateChange],
  );

  const open = useCallback(() => {
    if (markerDate === undefined) {
      return false;
    }
    const base = startOfDay(markerDate);
    grantRef.current = base;
    emittedRef.current = base.getTime();
    return true;
  }, [markerDate]);

  return { emit, open, grantRef, emittedRef };
};

/**
 * Web: the bar drag's session contract on a single control — travel
 * threshold, 1:1 tracking, Escape restores the date the drag started from.
 */
const useMarkerPointerDrag = ({
  enabled,
  open,
  emit,
  grantRef,
  options: { pxPerDay, dirSignRef, dragCleanupRef },
  setMarkerDragging,
}: {
  enabled: boolean;
  open: () => boolean;
  emit: (dayDelta: number) => void;
  grantRef: RefObject<Date | null>;
  options: MarkerOptions;
  setMarkerDragging: (dragging: boolean) => void;
}) =>
  useCallback(
    (e: { button?: number; clientX: number; stopPropagation?: () => void }) => {
      if (!enabled || (e.button !== undefined && e.button !== 0) || !open()) {
        return;
      }
      e.stopPropagation?.();
      dragCleanupRef.current?.();

      const startX = e.clientX;
      let active = false;
      let ended = false;
      let prevUserSelect = '';
      const toDayDelta = (dx: number) => dirSignRef.current * dxToDayDelta(dx, pxPerDay);

      // oxlint-disable eslint/no-use-before-define -- the session handlers reference one another (teardown detaches what onMove/onUp/onKey call); none runs before all are defined
      const teardown = () => {
        if (ended) {
          return;
        }
        ended = true;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('keydown', onKey, true);
        if (active) {
          document.body.style.userSelect = prevUserSelect;
        }
        setMarkerDragging(false);
        grantRef.current = null;
        dragCleanupRef.current = null;
      };

      const activate = () => {
        active = true;
        prevUserSelect = document.body.style.userSelect;
        document.body.style.userSelect = 'none';
        setMarkerDragging(true);
      };

      const onMove = (me: PointerEvent) => {
        const dx = me.clientX - startX;
        if (!active && Math.abs(dx) < DRAG_THRESHOLD_PX) {
          return;
        }
        if (!active) {
          activate();
        }
        emit(toDayDelta(dx));
      };

      const onUp = () => {
        teardown();
      };

      const onKey = (ke: KeyboardEvent) => {
        if (ke.key !== 'Escape' || !active) {
          return;
        }
        ke.stopPropagation();
        emit(0);
        teardown();
      };

      // oxlint-enable eslint/no-use-before-define
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('keydown', onKey, true);
      dragCleanupRef.current = teardown;
    },
    [enabled, open, emit, grantRef, pxPerDay, dirSignRef, dragCleanupRef, setMarkerDragging],
  );

/**
 * Native: the axis strip does not scroll, so the handle can claim the touch
 * immediately — no long-press lift to arbitrate against a scroller.
 */
const useMarkerNativeProps = ({
  enabled,
  open,
  emit,
  grantRef,
  options: { pxPerDay, dirSignRef },
  setMarkerDragging,
}: {
  enabled: boolean;
  open: () => boolean;
  emit: (dayDelta: number) => void;
  grantRef: RefObject<Date | null>;
  options: MarkerOptions;
  setMarkerDragging: (dragging: boolean) => void;
}) => {
  const sessionRef = useRef<{ startX: number } | null>(null);
  return useMemo<DragHandlerProps>(() => {
    if (!enabled || isWeb) {
      return {};
    }
    const end = () => {
      sessionRef.current = null;
      grantRef.current = null;
      setMarkerDragging(false);
    };
    return {
      onStartShouldSetResponder: () => true,
      onMoveShouldSetResponder: () => true,
      onResponderTerminationRequest: () => false,
      onResponderGrant: (e: GestureResponderEvent) => {
        if (!open()) {
          return;
        }
        sessionRef.current = { startX: e.nativeEvent.pageX };
        setMarkerDragging(true);
      },
      onResponderMove: (e: GestureResponderEvent) => {
        const session = sessionRef.current;
        if (session) {
          emit(dirSignRef.current * dxToDayDelta(e.nativeEvent.pageX - session.startX, pxPerDay));
        }
      },
      onResponderRelease: end,
      onResponderTerminate: end,
    };
  }, [enabled, open, emit, grantRef, pxPerDay, dirSignRef, setMarkerDragging]);
};

/** The controlled marker (a playhead the caller owns): pointer scrub, native scrub and arrow-key steps. */
export const useGanttMarker = (options: MarkerOptions) => {
  const { markerDate, onMarkerDateChange, enableMarkerDrag, hasDom, dirSignRef, setAnnouncement, t } = options;
  const enabled = (enableMarkerDrag ?? onMarkerDateChange !== undefined) && onMarkerDateChange !== undefined;
  const [markerDragging, setMarkerDragging] = useState(false);
  const { emit, open, grantRef, emittedRef } = useMarkerEmit(onMarkerDateChange, markerDate);

  const handleMarkerPointerDown = useMarkerPointerDrag({
    enabled: enabled && hasDom,
    open,
    emit,
    grantRef,
    options,
    setMarkerDragging,
  });
  const markerNativeProps = useMarkerNativeProps({ enabled, open, emit, grantRef, options, setMarkerDragging });

  const handleMarkerKeyboardMove = useCallback(
    (key: 'ArrowLeft' | 'ArrowRight', shiftKey: boolean) => {
      if (!enabled || markerDate === undefined) {
        return;
      }
      const physical = key === 'ArrowRight' ? 1 : -1;
      const dayDelta = physical * dirSignRef.current * (shiftKey ? 7 : 1);
      const next = addDays(startOfDay(markerDate), dayDelta);
      emittedRef.current = next.getTime();
      onMarkerDateChange?.(next);
      setAnnouncement(withInterp(t('Marker moved to {{date}}'), { date: formatAbsoluteDate(next) }));
    },
    [enabled, markerDate, onMarkerDateChange, dirSignRef, emittedRef, setAnnouncement, t],
  );

  return {
    markerDragEnabled: enabled,
    markerDragging,
    handleMarkerPointerDown,
    markerNativeProps,
    handleMarkerKeyboardMove,
  };
};
