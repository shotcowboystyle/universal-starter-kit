import { useEffect, useLayoutEffect } from 'react';
import type { RefObject } from 'react';

import { containsAcrossPanels } from '../shared/panel-portal';

// React Native defines a `window` global without DOM event methods, so a bare
// `typeof window` check is not enough — the floating cores mount this hook on
// native (unused there, but it must not crash).
export const canUseDom = typeof window !== 'undefined' && 'addEventListener' in window;

export const noop = () => {
  // intentionally empty
};

type RepositionRef = RefObject<(() => void) | null> | undefined;

const callReposition = (repositionRef: RepositionRef) => {
  repositionRef?.current?.();
};

const SCROLL_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Space', 'PageDown', 'PageUp', 'Home', 'End']);

/** When content is short (no scroll), both boundaries are "hit" so the wheel is always prevented. */
const wheelHitsBoundary = (scrollEl: HTMLElement, deltaY: number) => {
  const atTop = scrollEl.scrollTop <= 0 && deltaY < 0;
  const atBottom = scrollEl.scrollTop >= scrollEl.scrollHeight - scrollEl.clientHeight - 1 && deltaY > 0;
  return atTop || atBottom;
};

interface PageScrollLockOptions {
  /** The panel is open and mounted. */
  active: boolean;
  floatingRef: { current: HTMLElement | null };
  /** A nested scroll area whose boundaries also stop the page from scrolling. */
  scrollBoundaryRef?: RefObject<HTMLElement | null>;
  /** Set true on inside-panel wheel events, then repositionRef is called. */
  wheelGrowRef?: RefObject<boolean>;
  repositionRef?: RepositionRef;
}

interface WheelGuardInput {
  floatingEl: HTMLElement;
  scrollBoundaryRef?: RefObject<HTMLElement | null>;
  wheelGrowRef?: RefObject<boolean>;
  repositionRef?: RepositionRef;
}

const growOnWheel = (e: WheelEvent, { wheelGrowRef, repositionRef }: WheelGuardInput) => {
  if (wheelGrowRef && Math.abs(e.deltaY) > 0) {
    wheelGrowRef.current = true;
    callReposition(repositionRef);
  }
};

const wheelInsidePanel = (e: WheelEvent, input: WheelGuardInput) => {
  growOnWheel(e, input);
  // Use scrollBoundaryRef if provided (nested scroll), else use floating element.
  const scrollEl = input.scrollBoundaryRef?.current ?? input.floatingEl;
  if (wheelHitsBoundary(scrollEl, e.deltaY)) {
    e.preventDefault();
  }
};

const createWheelGuard = (input: WheelGuardInput) => (e: WheelEvent) => {
  if (e.target instanceof Node && input.floatingEl.contains(e.target)) {
    wheelInsidePanel(e, input);
    return;
  }
  // A nested panel is portaled outside this one; its own lock decides.
  if (containsAcrossPanels(input.floatingEl, e.target)) {
    return;
  }
  e.preventDefault();
};

const createKeyGuard = (floatingEl: HTMLElement) => (e: KeyboardEvent) => {
  if (!containsAcrossPanels(floatingEl, e.target) && SCROLL_KEYS.has(e.code)) {
    e.preventDefault();
  }
};

const createTouchGuard = (floatingEl: HTMLElement) => (e: TouchEvent) => {
  if (!containsAcrossPanels(floatingEl, e.target)) {
    e.preventDefault();
  }
};

/** Locks page scroll while an anchored panel is open; only the panel (and nested panels) may scroll. */
export const usePageScrollLock = ({
  active,
  floatingRef,
  scrollBoundaryRef,
  wheelGrowRef,
  repositionRef,
}: PageScrollLockOptions) => {
  useLayoutEffect(() => {
    if (!active || !canUseDom) {
      return noop;
    }
    const { scrollY } = window;
    const floatingEl = floatingRef.current;
    if (!floatingEl) {
      return noop;
    }

    const preventScroll = createWheelGuard({ floatingEl, scrollBoundaryRef, wheelGrowRef, repositionRef });
    const preventKeyScroll = createKeyGuard(floatingEl);
    const preventTouchScroll = createTouchGuard(floatingEl);

    window.scrollTo(0, scrollY);
    requestAnimationFrame(() => {
      window.scrollTo(0, scrollY);
    });

    // oxlint-disable-next-line github/require-passive-events -- the lock must preventDefault page scroll, which a passive listener cannot do
    document.addEventListener('wheel', preventScroll, { passive: false, capture: true });
    document.addEventListener('keydown', preventKeyScroll, { capture: true });
    // oxlint-disable-next-line github/require-passive-events -- the lock must preventDefault page scroll, which a passive listener cannot do
    document.addEventListener('touchmove', preventTouchScroll, { passive: false, capture: true });
    return () => {
      document.removeEventListener('wheel', preventScroll, { capture: true });
      document.removeEventListener('keydown', preventKeyScroll, { capture: true });
      document.removeEventListener('touchmove', preventTouchScroll, { capture: true });
    };
  }, [active, floatingRef, scrollBoundaryRef, wheelGrowRef, repositionRef]);
};

const isOffscreen = (element: HTMLElement) => {
  const rect = element.getBoundingClientRect();
  return rect.bottom < 0 || rect.top > window.innerHeight;
};

interface ViewportFollowOptions {
  open: boolean;
  triggerRef: RefObject<HTMLElement | null>;
  onOpenChangeRef: RefObject<(open: boolean) => void>;
  repositionRef?: RepositionRef;
}

/** Closes the panel once its trigger scrolls out of view; otherwise repositions on page scroll / resize. */
export const usePanelViewportFollow = ({ open, triggerRef, onOpenChangeRef, repositionRef }: ViewportFollowOptions) => {
  useEffect(() => {
    if (!open || !canUseDom) {
      return noop;
    }
    let rafId = 0;
    const throttled = () => {
      if (rafId) {
        return;
      }
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const trig = triggerRef.current;
        if (trig && isOffscreen(trig)) {
          onOpenChangeRef.current(false);
          return;
        }
        callReposition(repositionRef);
      });
    };
    // oxlint-disable-next-line github/prefer-observers -- page scroll has no observer equivalent; fixed panel must follow the trigger
    window.addEventListener('scroll', throttled);
    // oxlint-disable-next-line github/prefer-observers -- viewport resize, not an element resize
    window.addEventListener('resize', throttled);
    return () => {
      window.removeEventListener('scroll', throttled);
      window.removeEventListener('resize', throttled);
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [open, triggerRef, onOpenChangeRef, repositionRef]);
};
