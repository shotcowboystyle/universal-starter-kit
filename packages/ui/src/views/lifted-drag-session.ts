import { useEffect } from 'react';
import type { RefObject } from 'react';

/** Pixels of pointer travel before a press becomes a drag (clicks stay clicks below this). */
const DRAG_THRESHOLD_PX = 4;
/** Touch/pen hold before lift so vertical swipes still scroll the container. */
const TOUCH_LONG_PRESS_MS = 200;
/** Frames the overlay transform must hold still before the drop counts as settled. */
const SETTLED_FRAMES = 3;

/**
 * Settle completion: watch the overlay transform until it stops changing
 * (mechanical spring-rest detection — no timing constants). With
 * animation=none the position lands in one frame and this exits immediately.
 */
export const useSettleWatch = (
  isSettling: boolean,
  clearSettle: () => void,
  containerRef: RefObject<HTMLElement | null>,
  overlaySelector: string,
) => {
  useEffect(() => {
    let raf = 0;
    if (isSettling) {
      const el = containerRef.current?.querySelector<HTMLElement>(overlaySelector);
      if (!el || typeof requestAnimationFrame === 'undefined') {
        clearSettle();
      } else {
        let last: string | null = null;
        let stableFrames = 0;
        const check = () => {
          const current = getComputedStyle(el).transform;
          if (current === last) {
            stableFrames += 1;
          } else {
            stableFrames = 0;
            last = current;
          }
          if (stableFrames >= SETTLED_FRAMES) {
            clearSettle();
            return;
          }
          raf = requestAnimationFrame(check);
        };
        raf = requestAnimationFrame(check);
      }
    }
    return () => {
      if (raf !== 0) {
        cancelAnimationFrame(raf);
      }
    };
  }, [isSettling, clearSettle, containerRef, overlaySelector]);
};

export interface LiftedPointerSessionOptions {
  pointerType: string;
  startX: number;
  startY: number;
  /** Latest pointer position, read by the long-press lift and the auto-scroller. */
  pointerRef: { current: { x: number; y: number } };
  suppressClickRef: { current: boolean };
  /** Holds the running session's cleanup so a new press (or unmount) can end it. */
  sessionCleanupRef: { current: (() => void) | null };
  /** Try to lift the item at the pointer; true once the drag took hold. */
  beginLift: (x: number, y: number) => boolean;
  /** Pointer moved while lifted. */
  onDragMove: (event: PointerEvent) => void;
  /** Finish the drag: commit on release, cancel on Escape / pointercancel / teardown. */
  endDrag: (commit: boolean) => void;
}

/**
 * Window-level pointer session shared by the Kanban card and TreeView row
 * drags: mouse lifts after a travel threshold, touch/pen after a long press
 * (a swipe before that is a scroll and ends the session). Escape and
 * pointercancel abort; the trailing click is suppressed after a real drag.
 */
export const startLiftedPointerSession = (options: LiftedPointerSessionOptions): void => {
  const { pointerType, startX, startY, pointerRef, suppressClickRef, sessionCleanupRef, beginLift, endDrag } = options;
  let lifted = false;
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  let prevUserSelect = '';
  let prevCursor = '';

  const lift = (x: number, y: number) => {
    if (lifted) {
      return;
    }
    lifted = beginLift(x, y);
    if (!lifted) {
      return;
    }
    prevUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    prevCursor = document.documentElement.style.cursor;
    document.documentElement.style.cursor = 'grabbing';
  };

  // oxlint-disable eslint/no-use-before-define -- the session handlers reference one another (teardown detaches what onMove/onUp/onCancel call); none runs before all are defined
  const teardown = () => {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
    }
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('contextmenu', onContextMenu, true);
    sessionCleanupRef.current = null;
    if (lifted) {
      document.body.style.userSelect = prevUserSelect;
      document.documentElement.style.cursor = prevCursor;
      suppressClickRef.current = true;
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
  };

  /** Tear the session down; if a drag was live, end it (commit or cancel). */
  const finish = (commit: boolean) => {
    const wasLifted = lifted;
    teardown();
    if (wasLifted) {
      endDrag(commit);
    }
  };

  /** True once the press has become a drag; a finger that travels first is scrolling, so its session ends instead. */
  const crossThreshold = (me: PointerEvent): boolean => {
    if (Math.hypot(me.clientX - startX, me.clientY - startY) < DRAG_THRESHOLD_PX) {
      return false;
    }
    if (pointerType === 'mouse') {
      lift(me.clientX, me.clientY);
    } else {
      teardown();
    }
    return lifted;
  };

  const onMove = (me: PointerEvent) => {
    pointerRef.current = { x: me.clientX, y: me.clientY };
    if (!lifted && !crossThreshold(me)) {
      return;
    }
    options.onDragMove(me);
  };

  const onUp = () => {
    finish(true);
  };

  const onCancel = () => {
    finish(false);
  };

  const onKey = (ke: KeyboardEvent) => {
    if (ke.key !== 'Escape') {
      return;
    }
    ke.stopPropagation();
    finish(false);
  };

  // While lifted, claim touch moves so the page does not scroll out from
  // under the drag (registered non-passive on purpose).
  const onTouchMove = (te: TouchEvent) => {
    if (lifted) {
      te.preventDefault();
    }
  };
  const onContextMenu = (ce: Event) => {
    if (lifted || longPressTimer !== null) {
      ce.preventDefault();
    }
  };

  // oxlint-enable eslint/no-use-before-define
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey, true);
  // oxlint-disable-next-line github/require-passive-events -- non-passive on purpose: preventDefault must stop the page scrolling out from under a lifted drag
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('contextmenu', onContextMenu, true);
  sessionCleanupRef.current = () => {
    finish(false);
  };

  if (pointerType !== 'mouse') {
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      const p = pointerRef.current;
      lift(p.x || startX, p.y || startY);
    }, TOUCH_LONG_PRESS_MS);
    pointerRef.current = { x: startX, y: startY };
  }
};
