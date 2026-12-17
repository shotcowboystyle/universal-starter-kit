/**
 * Window-level pointer session shared by the Calendar and Gantt drag, resize
 * and create gestures, plus the native responder-session handle they share.
 */
import { useCallback, useMemo } from 'react';
import type { RefObject } from 'react';

/** Pixels of pointer travel before a press becomes a drag (clicks stay clicks below this). */
export const DRAG_THRESHOLD_PX = 4;
/** Touch pointers lift after a hold instead of a travel threshold. */
export const TOUCH_LONG_PRESS_MS = 300;
/** Touch travel allowed before a pending long-press yields to scrolling. */
export const TOUCH_SLOP_PX = 8;

export interface WebPointerSessionOptions {
  pointerType?: string;
  startX: number;
  startY: number;
  /** Travel needed before the session activates (mouse/pen). */
  thresholdPx?: number;
  /** Session became live (lift). */
  onActivate?: (pt: { x: number; y: number }) => void;
  /** Pointer moved while live. */
  onMove: (pt: { x: number; y: number }) => void;
  /** Pointer released while live. */
  onCommit: (pt: { x: number; y: number }) => void;
  /** Escape pressed while live (pointer may still be down). */
  onCancel: () => void;
  /** Pointer released before the session activated (plain tap/click). */
  onTapInstead?: () => void;
  /** Session fully torn down (always fires exactly once). */
  onSettled?: (activated: boolean, escaped: boolean) => void;
}

/**
 * Window-level pointer session with threshold (mouse/pen) or long-press
 * (touch) activation, Escape cancellation, and text-selection locking.
 * Returns a cleanup that cancels the session.
 */
export const startWebPointerSession = (options: WebPointerSessionOptions): (() => void) => {
  const threshold = options.thresholdPx ?? DRAG_THRESHOLD_PX;
  const isTouch = options.pointerType === 'touch';
  let active = false;
  let ended = false;
  let escaped = false;
  let liftArmed = !isTouch;
  let last = { x: options.startX, y: options.startY };
  let prevUserSelect = '';
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;

  const preventTouchScroll = (te: TouchEvent) => {
    if (active) {
      te.preventDefault();
    }
  };

  const activate = (pt: { x: number; y: number }) => {
    if (active) {
      return;
    }
    active = true;
    prevUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    options.onActivate?.(pt);
  };

  // oxlint-disable eslint/no-use-before-define -- the session handlers reference one another (teardown detaches what onMove/onUp/onKey call); none runs before all are defined
  const teardown = () => {
    if (ended) {
      return;
    }
    ended = true;
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
    }
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('touchmove', preventTouchScroll);
    if (active) {
      document.body.style.userSelect = prevUserSelect;
    }
    options.onSettled?.(active, escaped);
  };

  const onMove = (me: PointerEvent) => {
    last = { x: me.clientX, y: me.clientY };
    if (!active) {
      const travel = Math.hypot(me.clientX - options.startX, me.clientY - options.startY);
      if (isTouch && !liftArmed) {
        // Still waiting on the long press — a real swipe yields to scrolling.
        if (travel > TOUCH_SLOP_PX) {
          teardown();
        }
        return;
      }
      if (travel < threshold) {
        return;
      }
      activate(last);
    }
    options.onMove(last);
  };

  const onUp = (ue: PointerEvent) => {
    last = { x: ue.clientX, y: ue.clientY };
    const wasActive = active;
    teardown();
    if (wasActive) {
      options.onCommit(last);
    } else {
      options.onTapInstead?.();
    }
  };

  const onKey = (ke: KeyboardEvent) => {
    if (ke.key !== 'Escape' || !active) {
      return;
    }
    ke.stopPropagation();
    escaped = true;
    const cancel = options.onCancel;
    teardown();
    cancel();
  };

  // oxlint-enable eslint/no-use-before-define
  if (isTouch) {
    longPressTimer = setTimeout(() => {
      liftArmed = true;
      activate(last);
    }, TOUCH_LONG_PRESS_MS);
    // oxlint-disable-next-line github/require-passive-events -- non-passive on purpose: preventDefault must stop the page scrolling out from under a lifted drag
    window.addEventListener('touchmove', preventTouchScroll, { passive: false });
  }

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('keydown', onKey, true);
  return teardown;
};

interface NativeSessionHandlers<Grant, Move, Release, Terminate> {
  grant: Grant;
  move: Move;
  release: Release;
  terminate: Terminate;
}

/** The responder handlers of a native long-press session plus a live "is the lift active" query. */
export const useNativeSessionApi = <Grant, Move, Release, Terminate>(
  sessionRef: RefObject<{ dragging: boolean } | null>,
  handlers: NativeSessionHandlers<Grant, Move, Release, Terminate>,
) => {
  const { grant, move, release, terminate } = handlers;
  const isDragging = useCallback(() => sessionRef.current?.dragging === true, [sessionRef]);
  return useMemo(
    () => ({ grant, move, release, terminate, isDragging }),
    [grant, move, release, terminate, isDragging],
  );
};
