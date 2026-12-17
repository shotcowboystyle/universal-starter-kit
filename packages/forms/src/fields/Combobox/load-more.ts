/** Distance from the end of a list that counts as "near the end" for pagination. */
const LOAD_MORE_THRESHOLD = 100;

interface LoadMoreStep {
  call: boolean;
  triggered: boolean;
}

interface LoadMoreFlags {
  onLoadMore?: () => void;
  hasMore?: boolean;
  loading?: boolean;
}

/** Pagination is live only with a handler, more pages to fetch, and nothing already in flight. */
export const canLoadMore = ({ onLoadMore, hasMore, loading }: LoadMoreFlags): boolean =>
  onLoadMore !== undefined && hasMore === true && loading !== true;

/**
 * One scroll tick on a web list. Fires once on reaching the end and re-arms
 * only after the user scrolls back out of it.
 */
export const loadMoreStep = ({
  enabled,
  nearEnd,
  triggered,
}: {
  enabled: boolean;
  nearEnd: boolean;
  triggered: boolean;
}): LoadMoreStep => {
  if (!enabled) {
    return { call: false, triggered };
  }
  return nearEnd ? { call: !triggered, triggered: true } : { call: false, triggered: false };
};

/** Whether a DOM list's scroll position is near its end. */
export const isNearListEnd = ({ scrollHeight, scrollTop, clientHeight }: HTMLElement): boolean =>
  scrollHeight - scrollTop - clientHeight < LOAD_MORE_THRESHOLD;

/** Whether a native scroll view is near its end (it fires on every tick while there, unlike the web list). */
export const nativeLoadMoreDue = ({
  enabled,
  layoutHeight,
  offsetY,
  contentHeight,
}: {
  enabled: boolean;
  layoutHeight: number;
  offsetY: number;
  contentHeight: number;
}): boolean => enabled && contentHeight - offsetY - layoutHeight < LOAD_MORE_THRESHOLD;
