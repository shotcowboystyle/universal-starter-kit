import { useMemo, useRef } from 'react';
import type { RefObject } from 'react';

import { panelViewportPadding } from './use-floating-panel';

/** Refs holding how far a scroll-driven panel has been pinned and grown. */
export const usePanelGrowRefs = () => {
  const pinnedTopRef = useRef(0);
  const pinnedHeightRef = useRef(0);
  const grownRef = useRef(false);
  const growUpOnlyRef = useRef(false);
  const growDownOnlyRef = useRef(false);
  const lastScrollTopRef = useRef(0);
  // Refs are stable, so the bundle is too: callers can list it as a hook dependency.
  return useMemo(
    () => ({ pinnedTopRef, pinnedHeightRef, grownRef, growUpOnlyRef, growDownOnlyRef, lastScrollTopRef }),
    [pinnedTopRef, pinnedHeightRef, grownRef, growUpOnlyRef, growDownOnlyRef, lastScrollTopRef],
  );
};

export type PanelGrowRefs = ReturnType<typeof usePanelGrowRefs>;

export const resetPanelGrow = (refs: PanelGrowRefs) => {
  refs.pinnedTopRef.current = 0;
  refs.pinnedHeightRef.current = 0;
  refs.grownRef.current = false;
  refs.growUpOnlyRef.current = false;
  refs.growDownOnlyRef.current = false;
  refs.lastScrollTopRef.current = 0;
};

interface PanelBoxInput {
  /** The pin computed for this layout pass; seeds the refs only on the first pass. */
  pinnedTop: number;
  pinnedHeight: number;
  viewportHeight: number;
  totalContentHeight: number;
  isDropup: boolean;
}

/** Applies the grow-up / grow-down state to the pinned box and clamps it to the viewport. */
export const growPanelBox = (
  refs: PanelGrowRefs,
  { pinnedTop, pinnedHeight, viewportHeight, totalContentHeight, isDropup }: PanelBoxInput,
) => {
  const { pinnedTopRef, pinnedHeightRef, grownRef, growUpOnlyRef, growDownOnlyRef } = refs;
  if (pinnedTopRef.current === 0 && pinnedHeightRef.current === 0) {
    pinnedTopRef.current = pinnedTop;
    pinnedHeightRef.current = pinnedHeight;
  }

  let top = pinnedTopRef.current;
  let height = pinnedHeightRef.current;

  if (grownRef.current) {
    const canGrowDown = Math.max(0, viewportHeight - panelViewportPadding - (top + height));
    height += canGrowDown;
    const canGrowUp = Math.max(0, top - panelViewportPadding);
    top -= canGrowUp;
    height += canGrowUp;
  }

  if (growUpOnlyRef.current) {
    const canGrowUp = Math.max(0, top - panelViewportPadding);
    top -= canGrowUp;
    height += canGrowUp;
  }
  if (growDownOnlyRef.current) {
    const canGrowDown = Math.max(0, viewportHeight - panelViewportPadding - (top + height));
    height += canGrowDown;
  }

  height = Math.min(height, viewportHeight - top - panelViewportPadding);
  height = Math.min(height, totalContentHeight);
  height = Math.max(120, height);

  // When grown but content is shorter than viewport: anchor dropdown to bottom (gap above), dropup to top (gap below)
  const availableViewport = viewportHeight - 2 * panelViewportPadding;
  if ((grownRef.current || growUpOnlyRef.current || growDownOnlyRef.current) && height < availableViewport) {
    top = isDropup ? panelViewportPadding : viewportHeight - panelViewportPadding - height;
  }
  return { top, height };
};

/**
 * Turns a pending scroll-arrow press into a one-sided grow. Returns true when
 * the scroll event was an arrow press (the caller should then reposition).
 */
export const consumeArrowScroll = (
  arrowScrollDirRef: RefObject<'up' | 'down' | null>,
  refs: PanelGrowRefs,
  scrollTop: number,
): boolean => {
  const arrowDir = arrowScrollDirRef.current;
  if (arrowDir === null) {
    return false;
  }
  arrowScrollDirRef.current = null;
  refs.lastScrollTopRef.current = scrollTop;
  if (arrowDir === 'down') {
    refs.growUpOnlyRef.current = true;
  } else {
    refs.growDownOnlyRef.current = true;
  }
  return true;
};

interface PanelScrollInput {
  element: HTMLElement;
  isFill: boolean;
  /** True until the first layout pass has landed. */
  initializing: boolean;
  arrowScrollDirRef: RefObject<'up' | 'down' | null>;
  refs: PanelGrowRefs;
  reposition: () => void;
}

/**
 * Records a scroll of the panel viewport into the grow state: an arrow press
 * grows one side, any other real scroll grows both. Fill panels never grow.
 */
export const applyPanelScroll = ({
  element,
  isFill,
  initializing,
  arrowScrollDirRef,
  refs,
  reposition,
}: PanelScrollInput) => {
  if (isFill) {
    return;
  }
  const { scrollTop } = element;
  if (initializing) {
    refs.lastScrollTopRef.current = scrollTop;
    return;
  }
  if (consumeArrowScroll(arrowScrollDirRef, refs, scrollTop)) {
    reposition();
    return;
  }
  const delta = scrollTop - refs.lastScrollTopRef.current;
  refs.lastScrollTopRef.current = scrollTop;
  if (delta !== 0) {
    refs.grownRef.current = true;
    reposition();
  }
};
