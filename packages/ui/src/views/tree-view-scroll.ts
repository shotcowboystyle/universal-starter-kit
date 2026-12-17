import type { FlashListRef } from '@shopify/flash-list';
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { isWeb } from 'tamagui';

import {
  initialScrollLanded,
  isPositiveLength,
  isUserScroll,
  needsExpansionNotice,
  rowIntersectsViewport,
  sameScrollAttempt,
} from './tree-view-model';
import { treeRevealExpansion, treeRevealOffset } from './tree-view-reveal';
import type { FlatNode, ScrollAttempt, TreeMotion, TreeNode } from './tree-view-types';

const noop = (): void => undefined;

interface InitialScroll {
  offset: number;
  attempted?: ScrollAttempt;
}

/** The reveal currently being driven: which row, and whether it has been measured, mounted and visible. */
interface RevealIntent {
  id: string;
  requestId: number;
  complete: boolean;
  notifiedExpansion?: ReadonlySet<string>;
}

/** Per-mount scratchpad for the FlashList bridge, deliberately mutated from callbacks. */
interface ListInstance {
  hasNodes: boolean;
  attached: boolean;
  loaded: boolean;
  indexScrollRequested: boolean;
  offset: number;
}

export interface RevealRequest {
  id: string;
  requestId: number;
}

// ── Refs ────────────────────────────────────────────────────

interface ScrollRefsOptions {
  initialScrollOffset: number | undefined;
  onScrollOffsetChange: ((offset: number) => void) | undefined;
  hasNodes: boolean;
}

/** The caller's starting offset (clamped, non-finite reads as the top) until the first user scroll cancels it. */
const useInitialScroll = (initialScrollOffset: number | undefined) => {
  const initialScrollRef = useRef<InitialScroll | null>(
    initialScrollOffset === undefined
      ? null
      : { offset: Number.isFinite(initialScrollOffset) ? Math.max(0, initialScrollOffset) : 0 },
  );
  const cancelInitialScroll = useCallback(() => {
    initialScrollRef.current = null;
  }, []);
  return { initialScrollRef, cancelInitialScroll };
};

/** The mutable bridge state between the tree and its FlashList. */
export const useScrollRefs = <T>({ initialScrollOffset, onScrollOffsetChange, hasNodes }: ScrollRefsOptions) => {
  const flashListRef = useRef<FlashListRef<FlatNode<T>>>(null);
  const { initialScrollRef, cancelInitialScroll } = useInitialScroll(initialScrollOffset);
  const listInstance = useMemo<ListInstance>(
    () => ({ hasNodes, attached: false, loaded: false, indexScrollRequested: false, offset: 0 }),
    [hasNodes],
  );
  const scrollActiveRef = useRef(true);
  const lastReportedOffsetRef = useRef<number | null>(null);
  const offsetCallbackRef = useRef(onScrollOffsetChange);
  useLayoutEffect(() => {
    offsetCallbackRef.current = onScrollOffsetChange;
  }, [onScrollOffsetChange]);
  const revealIntentRef = useRef<RevealIntent | null>(null);
  const scrollFrameRef = useRef<number | null>(null);
  const scrollStepRef = useRef<() => void>(noop);
  const renderedRowsRef = useRef(new Set<string>());
  return useMemo(
    () => ({
      flashListRef,
      initialScrollRef,
      cancelInitialScroll,
      listInstance,
      scrollActiveRef,
      lastReportedOffsetRef,
      offsetCallbackRef,
      revealIntentRef,
      scrollFrameRef,
      scrollStepRef,
      renderedRowsRef,
    }),
    [initialScrollRef, cancelInitialScroll, listInstance],
  );
};

export type ScrollRefs<T> = ReturnType<typeof useScrollRefs<T>>;

// ── Measurement ─────────────────────────────────────────────

interface ScrollBounds<T> {
  list: FlashListRef<FlatNode<T>>;
  width: number;
  height: number;
  contentHeight: number;
  maxOffset: number;
}

/** Whether a web container has a usable box (native has none to measure). */
const containerUsable = (el: HTMLElement | null): boolean => {
  if (!isWeb) {
    return true;
  }
  const rect = el?.getBoundingClientRect();
  return rect !== undefined && isPositiveLength(rect.width) && isPositiveLength(rect.height);
};

const measureList = <T>(list: FlashListRef<FlatNode<T>>, el: HTMLElement | null): ScrollBounds<T> | null => {
  if (!containerUsable(el)) {
    return null;
  }
  const viewport = list.getWindowSize();
  const contentHeight = list.getChildContainerDimensions().height + list.getFirstItemOffset();
  if (![viewport.width, viewport.height, contentHeight].every(isPositiveLength)) {
    return null;
  }
  return {
    list,
    width: viewport.width,
    height: viewport.height,
    contentHeight,
    maxOffset: Math.max(0, contentHeight - viewport.height),
  };
};

/** Whether anything still needs the scroll scheduler: a restore, an incomplete reveal or an offset observer. */
const hasScrollWork = <T>({ initialScrollRef, revealIntentRef, offsetCallbackRef }: ScrollRefs<T>): boolean =>
  Boolean(initialScrollRef.current) ||
  (revealIntentRef.current !== null && !revealIntentRef.current.complete) ||
  Boolean(offsetCallbackRef.current);

/** Reports a bounded offset to the consumer once per distinct value. */
const reportOffset = <T>({ offsetCallbackRef, lastReportedOffsetRef }: ScrollRefs<T>, bounded: number) => {
  if (offsetCallbackRef.current && lastReportedOffsetRef.current !== bounded) {
    lastReportedOffsetRef.current = bounded;
    offsetCallbackRef.current(bounded);
  }
};

// ── Bridge ──────────────────────────────────────────────────

/** Bounds, offset observation, frame scheduling and attach/detach for the list. */
export const useScrollBridge = <T>(refs: ScrollRefs<T>, containerRef: RefObject<HTMLElement | null>) => {
  const {
    flashListRef,
    initialScrollRef,
    listInstance,
    scrollActiveRef,
    scrollFrameRef,
    scrollStepRef,
    revealIntentRef,
  } = refs;
  const { cancelInitialScroll } = refs;

  const scrollBounds = useCallback((): ScrollBounds<T> | null => {
    const list = flashListRef.current;
    const ready = scrollActiveRef.current && listInstance.attached && listInstance.loaded;
    return ready && list ? measureList(list, containerRef.current) : null;
  }, [containerRef, flashListRef, listInstance, scrollActiveRef]);

  const observeOffset = useCallback(
    (offset: number, fromEvent = false) => {
      if (!scrollActiveRef.current || !listInstance.attached || !Number.isFinite(offset)) {
        return;
      }
      if (fromEvent && isUserScroll(initialScrollRef.current?.attempted, offset, listInstance.offset)) {
        cancelInitialScroll();
      }
      // oxlint-disable-next-line react/immutability -- listInstance is a per-mount scratchpad for the FlashList bridge, deliberately mutated from callbacks and re-created only when the list mounts or unmounts
      listInstance.offset = offset;
      const bounds = scrollBounds();
      if (!bounds) {
        return;
      }
      const bounded = Math.max(0, Math.min(offset, bounds.maxOffset));
      const initial = initialScrollRef.current;
      if (initial && !initialScrollLanded(initial, bounded, bounds.maxOffset)) {
        return;
      }
      initialScrollRef.current = null;
      reportOffset(refs, bounded);
    },
    [cancelInitialScroll, initialScrollRef, listInstance, refs, scrollActiveRef, scrollBounds],
  );

  const scheduleScroll = useCallback(() => {
    if (!scrollActiveRef.current || !listInstance.attached || scrollFrameRef.current !== null || !hasScrollWork(refs)) {
      return;
    }
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      if (listInstance.attached) {
        scrollStepRef.current();
      }
    });
  }, [listInstance, refs, scrollActiveRef, scrollFrameRef, scrollStepRef]);

  const attachList = useCallback(
    (list: FlashListRef<FlatNode<T>> | null) => {
      flashListRef.current = list;
      // oxlint-disable-next-line react/immutability -- listInstance is the per-mount scratchpad for the FlashList bridge; the ref callback records attach/detach on it
      listInstance.attached = list !== null;
      if (!list) {
        listInstance.loaded = false;
        if (initialScrollRef.current) {
          delete initialScrollRef.current.attempted;
        }
        if (scrollFrameRef.current !== null) {
          cancelAnimationFrame(scrollFrameRef.current);
        }
        scrollFrameRef.current = null;
      }
    },
    [flashListRef, initialScrollRef, listInstance, scrollFrameRef],
  );

  useLayoutEffect(() => {
    scrollActiveRef.current = true;
    return () => {
      scrollActiveRef.current = false;
      revealIntentRef.current = null;
      if (scrollFrameRef.current !== null) {
        cancelAnimationFrame(scrollFrameRef.current);
      }
      scrollFrameRef.current = null;
    };
  }, [revealIntentRef, scrollActiveRef, scrollFrameRef]);

  return useMemo(
    () => ({ scrollBounds, observeOffset, scheduleScroll, attachList }),
    [scrollBounds, observeOffset, scheduleScroll, attachList],
  );
};

export type ScrollBridge<T> = ReturnType<typeof useScrollBridge<T>>;

/** Scrolls a row into view, remembering that an index scroll was requested. */
export const useScrollToIndex = <T>(
  { flashListRef, listInstance, cancelInitialScroll }: ScrollRefs<T>,
  rowCount: number,
) =>
  useCallback(
    (index: number) => {
      if (index >= 0 && index < rowCount) {
        cancelInitialScroll();
        // oxlint-disable-next-line react/immutability -- listInstance is the per-mount FlashList bridge scratchpad; it records that an index scroll was requested
        listInstance.indexScrollRequested = true;
        void flashListRef.current?.scrollToIndex({ index, animated: true });
      }
    },
    [cancelInitialScroll, flashListRef, listInstance, rowCount],
  );

/** The list's load / scroll callbacks, all inert once the tree unmounts or the list detaches. */
export const useListHandlers = <T>(
  refs: ScrollRefs<T>,
  { scheduleScroll, observeOffset }: ScrollBridge<T>,
  recordScroll: (y: number) => void,
) => {
  const { listInstance, scrollActiveRef, cancelInitialScroll } = refs;

  const handleLoad = useCallback(() => {
    if (!scrollActiveRef.current || !listInstance.attached) {
      return;
    }
    // oxlint-disable-next-line react/immutability -- listInstance is the per-mount FlashList bridge scratchpad; onLoad records that the list loaded
    listInstance.loaded = true;
    scheduleScroll();
  }, [listInstance, scheduleScroll, scrollActiveRef]);

  const handleScrollBeginDrag = useCallback(() => {
    if (scrollActiveRef.current && listInstance.attached) {
      cancelInitialScroll();
    }
  }, [cancelInitialScroll, listInstance, scrollActiveRef]);

  const handleScroll = useCallback(
    (y: number) => {
      if (!scrollActiveRef.current || !listInstance.attached) {
        return;
      }
      if (Number.isFinite(y)) {
        recordScroll(y);
        observeOffset(y, true);
      }
      scheduleScroll();
    },
    [listInstance, observeOffset, recordScroll, scheduleScroll, scrollActiveRef],
  );

  return { handleLoad, handleScrollBeginDrag, handleScroll };
};

// ── Reveal / initial-offset step ────────────────────────────

interface StepContext<T> {
  refs: ScrollRefs<T>;
  bridge: ScrollBridge<T>;
  containerRef: RefObject<HTMLElement | null>;
  nodes: TreeNode<T>[];
  expandedIds: ReadonlySet<string>;
  flatNodes: FlatNode<T>[];
  motion: TreeMotion | null;
  setMotion: Dispatch<SetStateAction<TreeMotion | null>>;
  setExpandedIds: (next: ReadonlySet<string>) => void;
  onRevealComplete: ((request: RevealRequest) => void) | undefined;
}

/** The list's current offset: delivered events only once an index scroll was requested. */
const currentOffset = <T>(refs: ScrollRefs<T>, list: FlashListRef<FlatNode<T>>): number =>
  refs.listInstance.indexScrollRequested ? refs.listInstance.offset : list.getAbsoluteLastScrollOffset();

/** Feeds the list's current offset to the observer on each frame. */
const observeCurrent = <T>({ refs, bridge }: StepContext<T>) => {
  const list = refs.flashListRef.current;
  if (list) {
    // Index preparation changes FlashList's getter before transport completes.
    // Once requested, only delivered events can advance this list's observation.
    bridge.observeOffset(currentOffset(refs, list));
  }
};

/** Restores the initial offset once per viewport / content size. */
const restoreInitial = <T>({ refs, bridge, flatNodes }: StepContext<T>) => {
  const initial = refs.initialScrollRef.current;
  const bounds = bridge.scrollBounds();
  if (!initial || !bounds || flatNodes.length === 0) {
    return;
  }
  const target = Math.min(initial.offset, bounds.maxOffset);
  if (sameScrollAttempt(initial.attempted, target, bounds)) {
    return;
  }
  initial.attempted = { target, width: bounds.width, height: bounds.height, contentHeight: bounds.contentHeight };
  bounds.list.scrollToOffset({ offset: target, animated: false });
};

interface RowGeometry {
  layout: { y: number; height: number; isHeightMeasured?: boolean };
  viewportHeight: number;
  offset: number;
  top: number;
}

/** Layout of a row inside the list's viewport, or null until it can be measured. */
const rowGeometry = <T>(
  { refs, containerRef }: StepContext<T>,
  list: FlashListRef<FlatNode<T>>,
  index: number,
): RowGeometry | null => {
  const viewport = list.getWindowSize();
  const layout = containerUsable(containerRef.current) && viewport.width > 0 ? list.getLayout(index) : undefined;
  if (!layout) {
    return null;
  }
  return {
    layout,
    viewportHeight: viewport.height,
    offset: currentOffset(refs, list),
    top: layout.y + list.getFirstItemOffset(),
  };
};

/** Whether FlashList reports the row inside its computed visible window. */
const withinVisibleRange = <T>(list: FlashListRef<FlatNode<T>>, index: number): boolean => {
  const range = list.computeVisibleIndices();
  return index >= range.startIndex && index <= range.endIndex;
};

/** Whether the target row is measured, mounted and inside the viewport. */
const rowRevealed = <T>(
  { refs }: StepContext<T>,
  list: FlashListRef<FlatNode<T>>,
  intent: RevealIntent,
  index: number,
  geometry: RowGeometry,
): boolean => {
  const { layout, top, offset, viewportHeight } = geometry;
  const inRange = refs.listInstance.indexScrollRequested || withinVisibleRange(list, index);
  const rendered = rowIntersectsViewport(top, layout.height, offset, viewportHeight) && inRange;
  return (
    refs.revealIntentRef.current === intent &&
    layout.isHeightMeasured === true &&
    refs.renderedRowsRef.current.has(intent.id) &&
    rendered
  );
};

/** Scrolls the reveal target into view and completes the intent once it is. */
const scrollToReveal = <T>(ctx: StepContext<T>, intent: RevealIntent) => {
  const list = ctx.refs.flashListRef.current;
  const index = ctx.flatNodes.findIndex((item) => item.node.id === intent.id);
  const geometry = list && index !== -1 ? rowGeometry(ctx, list, index) : null;
  if (!list || !geometry) {
    return;
  }
  const { top, offset, layout, viewportHeight } = geometry;
  const nextOffset = treeRevealOffset({ y: top, height: layout.height }, offset, viewportHeight);
  if (nextOffset === undefined) {
    return;
  }
  if (Math.abs(nextOffset - offset) >= 1) {
    // FlashList's scrollToIndex has uncancellable delayed steps. Immediate offsets
    // let the next layout/scroll event correct estimates using only the latest intent.
    list.scrollToOffset({ offset: nextOffset, animated: false });
    return;
  }
  if (rowRevealed(ctx, list, intent, index, geometry)) {
    intent.complete = true;
    ctx.onRevealComplete?.({ id: intent.id, requestId: intent.requestId });
  }
};

/** Expands the target's ancestors (once per distinct set), waits out motion, then scrolls. */
const advanceReveal = <T>(ctx: StepContext<T>, intent: RevealIntent) => {
  const next = treeRevealExpansion(ctx.nodes, ctx.expandedIds, intent.id);
  if (!next) {
    return;
  }
  if (next !== ctx.expandedIds) {
    if (needsExpansionNotice(intent.notifiedExpansion, next)) {
      intent.notifiedExpansion = next;
      ctx.setExpandedIds(next);
    }
    return;
  }
  if (ctx.motion) {
    ctx.setMotion(null);
    return;
  }
  scrollToReveal(ctx, intent);
};

/** One scheduler frame: observe, then drive the reveal or the initial-offset restore. */
const runScrollStep = <T>(ctx: StepContext<T>, step: () => void) => {
  const { refs, bridge } = ctx;
  observeCurrent(ctx);
  if (!refs.scrollActiveRef.current) {
    return;
  }
  if (refs.scrollStepRef.current !== step) {
    bridge.scheduleScroll();
    return;
  }
  const intent = refs.revealIntentRef.current;
  if (intent && !intent.complete) {
    advanceReveal(ctx, intent);
  } else {
    restoreInitial(ctx);
  }
};

/** Starts tracking a new reveal request, or clears the intent when there is none. */
const syncRevealIntent = <T>(
  { revealIntentRef, cancelInitialScroll }: ScrollRefs<T>,
  revealId: string | undefined,
  revealRequestId: number | undefined,
) => {
  if (revealId === undefined || revealRequestId === undefined) {
    revealIntentRef.current = null;
  } else if (revealIntentRef.current?.id !== revealId || revealIntentRef.current?.requestId !== revealRequestId) {
    cancelInitialScroll();
    revealIntentRef.current = { id: revealId, requestId: revealRequestId, complete: false };
  }
};

interface RevealEffectOptions<T> extends Omit<StepContext<T>, 'onRevealComplete'> {
  revealRequest: RevealRequest | undefined;
  onRevealComplete: ((request: RevealRequest) => void) | undefined;
  /** A viewport height change must re-run the reveal and offset step. */
  viewportHeight: number;
}

/** Re-installs the scheduler step whenever anything it reads changes. */
export const useRevealEffect = <T>(options: RevealEffectOptions<T>) => {
  const { refs, bridge, revealRequest, viewportHeight } = options;
  const { scrollStepRef } = refs;
  const { nodes, expandedIds, flatNodes, motion, setMotion, setExpandedIds, containerRef, onRevealComplete } = options;
  const revealId = revealRequest?.id;
  const revealRequestId = revealRequest?.requestId;
  const { scheduleScroll } = bridge;

  useLayoutEffect(() => {
    syncRevealIntent(refs, revealId, revealRequestId);
    const ctx: StepContext<T> = {
      refs,
      bridge,
      containerRef,
      nodes,
      expandedIds,
      flatNodes,
      motion,
      setMotion,
      setExpandedIds,
      onRevealComplete,
    };
    const step = () => {
      runScrollStep(ctx, step);
    };
    scrollStepRef.current = step;
    scheduleScroll();
  }, [
    nodes,
    expandedIds,
    setExpandedIds,
    flatNodes,
    revealId,
    revealRequestId,
    onRevealComplete,
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a viewport height change must re-run the reveal and offset step
    viewportHeight,
    motion,
    setMotion,
    scheduleScroll,
    bridge,
    containerRef,
    refs,
    scrollStepRef,
  ]);
};
