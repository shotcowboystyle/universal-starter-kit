/** Smallest pinned panel height; below this the list is unusable. */
const MIN_PINNED_HEIGHT = 120;
const SCROLL_EPSILON = 0.5;

interface IdealTopInput {
  /** A single-select with a chosen row: the panel covers the trigger with that row. */
  hasSelection: boolean;
  isDropup: boolean;
  triggerTop: number;
  triggerBottom: number;
  itemOffsetTop: number;
  totalContentHeight: number;
}

/**
 * Cover-alignment (OVERLAY_ANCHOR_GAP rule): the panel's border-box top
 * coincides with the trigger's border-box top EXACTLY, so frame, corner
 * arc and row text all line up. A dropup with no selection hangs the panel's
 * bottom on the trigger's bottom instead.
 */
export const idealOverlayTop = ({
  hasSelection,
  isDropup,
  triggerTop,
  triggerBottom,
  itemOffsetTop,
  totalContentHeight,
}: IdealTopInput): number =>
  !hasSelection && isDropup ? triggerBottom - totalContentHeight : triggerTop - itemOffsetTop;

interface PinnedInput {
  idealTop: number;
  totalContentHeight: number;
  viewportHeight: number;
  viewportPadding: number;
}

/** The ideal box clamped into the viewport, never shorter than the minimum. */
export const pinnedExtent = ({ idealTop, totalContentHeight, viewportHeight, viewportPadding }: PinnedInput) => {
  const pinnedTop = Math.max(viewportPadding, idealTop);
  const pinnedBottom = Math.min(viewportHeight - viewportPadding, idealTop + totalContentHeight);
  return { pinnedTop, pinnedHeight: Math.max(MIN_PINNED_HEIGHT, pinnedBottom - pinnedTop) };
};

interface AlignInput {
  top: number;
  itemOffsetTop: number;
  triggerTop: number;
  scrollTop: number;
  maxScrollTop: number;
  totalContentHeight: number;
  viewportHeight: number;
  viewportPadding: number;
}

export interface RowAlignment {
  /** New scrollTop, or null when the current one already lines the row up. */
  scrollTo: number | null;
  /** A shifted box when the row could not be reached by scrolling alone. */
  adjusted: { top: number; maxHeight: number } | null;
}

/**
 * Row-over-trigger: row y (top + border + offsetTop − scroll) must land on the
 * trigger's content edge. Scroll as far as allowed; when the scroll range
 * runs out, move the box by the remaining deficit instead.
 */
export const alignRowOverTrigger = (input: AlignInput): RowAlignment => {
  const { top, itemOffsetTop, triggerTop, scrollTop, maxScrollTop, totalContentHeight } = input;
  const neededScroll = top + itemOffsetTop - triggerTop;
  const clampedScrollTop = Math.max(0, Math.min(neededScroll, maxScrollTop));
  const scrollTo = Math.abs(scrollTop - clampedScrollTop) > SCROLL_EPSILON ? clampedScrollTop : null;
  if (Math.abs(neededScroll - clampedScrollTop) <= SCROLL_EPSILON) {
    return { scrollTo, adjusted: null };
  }
  const adjustedTop = Math.max(input.viewportPadding, top - (neededScroll - clampedScrollTop));
  const remainingContentHeight = totalContentHeight - clampedScrollTop;
  return {
    scrollTo,
    adjusted: {
      top: adjustedTop,
      maxHeight: Math.min(remainingContentHeight, input.viewportHeight - adjustedTop - input.viewportPadding),
    },
  };
};
