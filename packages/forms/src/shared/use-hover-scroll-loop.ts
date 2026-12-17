import { useCallback, useEffect, useRef } from 'react';
import type { RefObject } from 'react';

interface HoverScrollLoopOptions<TDirection extends string> {
  scrollRef: RefObject<HTMLElement | null>;
  /** Written while the loop scrolls, so the owner can tell an arrow scroll from a user scroll. */
  arrowScrollDirRef: RefObject<TDirection | null>;
  /** Direction this arrow scrolls toward. */
  direction: TDirection;
  /** The arrow is shown; the loop pauses on user scrolls only while it is. */
  visible: boolean;
  /** Pixels still scrollable toward this arrow's edge. Must be referentially stable. */
  distanceToEdge: (el: HTMLElement) => number;
  /** Scrolls `el` by `px` (>= 0) toward this arrow's edge. Must be referentially stable. */
  scrollToward: (el: HTMLElement, px: number) => void;
}

const resumeDelay = 100;

/**
 * Hover-to-scroll loop behind a scroll arrow: while the pointer rests on the
 * arrow the scroller advances each frame, pausing while the user scrolls and
 * resuming once that settles.
 */
export const useHoverScrollLoop = <TDirection extends string>({
  scrollRef,
  arrowScrollDirRef,
  direction,
  visible,
  distanceToEdge,
  scrollToward,
}: HoverScrollLoopOptions<TDirection>) => {
  const animationFrameRef = useRef(0);
  const lastTimeRef = useRef(0);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoveringRef = useRef(false);
  const activeRef = useRef(false);
  const selfScrollingRef = useRef(false);

  const stopLoop = useCallback(() => {
    activeRef.current = false;
    cancelAnimationFrame(animationFrameRef.current);
    animationFrameRef.current = 0;
  }, []);

  const startLoop = useCallback(() => {
    if (activeRef.current || !hoveringRef.current) {
      return;
    }
    activeRef.current = true;
    lastTimeRef.current = performance.now();
    const stepScroll = (el: HTMLElement) => {
      const now = performance.now();
      const elapsed = now - lastTimeRef.current;
      lastTimeRef.current = now;
      const px = Math.min(elapsed / 2, Math.max(distanceToEdge(el), 0));
      if (px > 0) {
        selfScrollingRef.current = true;
        arrowScrollDirRef.current = direction;
        scrollToward(el, px);
      }
    };
    const tick = () => {
      const el = scrollRef.current;
      if (!el || !hoveringRef.current || !activeRef.current) {
        activeRef.current = false;
        return;
      }
      stepScroll(el);
      animationFrameRef.current = requestAnimationFrame(tick);
    };
    animationFrameRef.current = requestAnimationFrame(tick);
  }, [scrollRef, arrowScrollDirRef, direction, distanceToEdge, scrollToward]);

  const openTimestampRef = useRef(0);
  useEffect(() => {
    openTimestampRef.current = performance.now();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `visible` is the trigger: each open/close restamps the open time
  }, [visible]);

  const handlePointerEnter = useCallback(() => {
    hoveringRef.current = true;
    const elapsed = performance.now() - openTimestampRef.current;
    const wasOverOnOpen = elapsed < 80;
    if (wasOverOnOpen) {
      if (resumeTimerRef.current !== null) {
        clearTimeout(resumeTimerRef.current);
      }
      resumeTimerRef.current = setTimeout(() => {
        resumeTimerRef.current = null;
        if (hoveringRef.current) {
          startLoop();
        }
      }, 600);
    } else {
      startLoop();
    }
  }, [startLoop]);

  const handlePointerLeave = useCallback(() => {
    hoveringRef.current = false;
    if (resumeTimerRef.current !== null) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    stopLoop();
  }, [stopLoop]);

  // oxlint-disable-next-line react-doctor/effect-needs-cleanup -- the resume timer lives in resumeTimerRef and is cleared by handlePointerLeave on unmount
  useEffect(() => {
    const el = visible ? scrollRef.current : null;
    const onScroll = () => {
      if (selfScrollingRef.current) {
        selfScrollingRef.current = false;
        return;
      }
      if (!hoveringRef.current) {
        return;
      }
      stopLoop();
      if (resumeTimerRef.current !== null) {
        clearTimeout(resumeTimerRef.current);
      }
      resumeTimerRef.current = setTimeout(() => {
        resumeTimerRef.current = null;
        if (hoveringRef.current) {
          startLoop();
        }
      }, resumeDelay);
    };
    // oxlint-disable-next-line github/prefer-observers -- needs scroll events caused by the user wheel/drag, not visibility changes
    el?.addEventListener('scroll', onScroll);
    return () => {
      el?.removeEventListener('scroll', onScroll);
    };
  }, [scrollRef, visible, startLoop, stopLoop]);

  useEffect(
    () => () => {
      handlePointerLeave();
    },
    [handlePointerLeave],
  );

  return { handlePointerEnter, handlePointerLeave };
};
