/**
 * useInfiniteRows - accumulation + prefetch engine for DataTable's
 * `paginationMode="infinite"`.
 *
 * Two data shapes, one contract:
 *
 * - Client mode (no `loadPage`): all rows are already in memory; the hook
 *   only tracks how many page-chunks are revealed (`loadedPages`). "Prefetch"
 *   is trivial — appending is a synchronous slice.
 * - Loader mode (`loadPage` provided): the hook owns a small page cache
 *   keyed by page index. Page N+1 is pre-loaded in the background as soon
 *   as page N is appended (including page 0 on initial load), so the append
 *   at the scroll tail resolves instantly from cache.
 *
 * Reset semantics: any change to sorting / filters / column filters /
 * global search / page size invalidates the cache and restarts from page 0
 * (a generation counter drops stale in-flight responses).
 *
 * Framework-agnostic by design: `loadPage` is a plain async callback, so
 * adapters supply their own fetching without this package knowing about them.
 */

import type { ColumnFiltersState } from '@tanstack/react-table';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';

import type { DataTablePageLoader, PageLoadResult, TableFilter, TableSorting } from '../types';

export interface UseInfiniteRowsOptions<TData = unknown> {
  /** paginationMode === "infinite" */
  enabled: boolean;
  /** Async page loader; when omitted, client mode (in-memory slicing) is used */
  loadPage?: DataTablePageLoader<TData>;
  pageSize: number;
  sorting: TableSorting[];
  filters: TableFilter[];
  columnFilters: ColumnFiltersState;
  globalFilter?: string;
}

export interface UseInfiniteRowsReturn<TData = unknown> {
  /** True when infinite mode drives the loader path (loadPage provided) */
  isLoaderMode: boolean;
  /** Accumulated rows from the loader (loader mode only; [] otherwise) */
  rows: TData[];
  /** Number of revealed page-chunks (client mode; loader mode mirrors pages loaded) */
  loadedPages: number;
  /** Total row count reported by the loader, when known */
  totalCount?: number;
  /** Loader mode: no further pages exist */
  exhausted: boolean;
  /** Loader mode: page 0 for the current query is still loading AND no previous rows exist */
  isInitialLoading: boolean;
  /**
   * Loader mode: the query key changed and a new page 0 is in flight, but
   * the previous query's rows are still on screen (keepPreviousData).
   */
  isFetching: boolean;
  /** True while `rows` belong to the previous query key. */
  isPlaceholderData: boolean;
  /** Loader mode: a page append is awaiting the loader (cache miss) */
  isAppending: boolean;
  /** Append the next page (loader mode) */
  loadMore: () => void;
  /** Reveal the next chunk (client mode); maxRowCount clamps exhaustion */
  loadMoreClient: (maxRowCount: number) => void;
}

const isLastPage = (result: PageLoadResult, pagesLoaded: number, pageSize: number): boolean => {
  if (result.rows.length < pageSize) {
    return true;
  }
  if (result.totalCount != null && pagesLoaded * pageSize >= result.totalCount) {
    return true;
  }
  return false;
};

interface PageQuery {
  sorting: TableSorting[];
  filters: TableFilter[];
  columnFilters: ColumnFiltersState;
  globalFilter?: string;
  pageSize: number;
}

/** Loader-mode state setters (all stable identities, so effects and callbacks may close over them). */
interface LoaderActions<TData> {
  setPages: Dispatch<SetStateAction<TData[][]>>;
  setTotalCount: Dispatch<SetStateAction<number | undefined>>;
  setExhausted: Dispatch<SetStateAction<boolean>>;
  setIsInitialLoading: Dispatch<SetStateAction<boolean>>;
  setIsFetching: Dispatch<SetStateAction<boolean>>;
  setIsPlaceholderData: Dispatch<SetStateAction<boolean>>;
  setIsAppending: Dispatch<SetStateAction<boolean>>;
}

/** The page cache: in-flight promises, resolved results, and the generation that drops stale responses. */
interface PageFetcher<TData> {
  generationRef: RefObject<number>;
  cacheRef: RefObject<Map<number, Promise<PageLoadResult<TData>>>>;
  /** Pages whose promise already resolved — appended synchronously (no tail skeleton). */
  resolvedRef: RefObject<Map<number, PageLoadResult<TData>>>;
  appendPendingRef: RefObject<boolean>;
  ensurePage: (pageIndex: number) => Promise<PageLoadResult<TData>>;
}

interface LoaderContext<TData> {
  fetcher: PageFetcher<TData>;
  actions: LoaderActions<TData>;
  queryRef: RefObject<PageQuery>;
}

/** Records a settled page; a failed load is evicted so the next loadMore retries instead of caching the rejection. */
const trackSettled = async <TData>(
  fetcher: Pick<PageFetcher<TData>, 'generationRef' | 'cacheRef' | 'resolvedRef'>,
  pageIndex: number,
  promise: Promise<PageLoadResult<TData>>,
  generation: number,
) => {
  try {
    const result = await promise;
    if (generation === fetcher.generationRef.current) {
      fetcher.resolvedRef.current.set(pageIndex, result);
    }
  } catch {
    // The caller's await surfaces the error; eviction is all this tracker owes.
    if (fetcher.cacheRef.current.get(pageIndex) === promise) {
      fetcher.cacheRef.current.delete(pageIndex);
    }
  }
};

const usePageFetcher = <TData>(
  loadPageRef: RefObject<DataTablePageLoader<TData> | undefined>,
  queryRef: RefObject<PageQuery>,
): PageFetcher<TData> => {
  const generationRef = useRef(0);
  const cacheRef = useRef<Map<number, Promise<PageLoadResult<TData>>>>(new Map());
  const resolvedRef = useRef<Map<number, PageLoadResult<TData>>>(new Map());
  const appendPendingRef = useRef(false);

  const ensurePage = useCallback(
    async (pageIndex: number): Promise<PageLoadResult<TData>> => {
      const cached = cacheRef.current.get(pageIndex);
      if (cached) {
        return await cached;
      }
      const loader = loadPageRef.current;
      if (!loader) {
        return { rows: [] };
      }
      const generation = generationRef.current;
      const promise = loader({ pageIndex, ...queryRef.current });
      cacheRef.current.set(pageIndex, promise);
      void trackSettled({ generationRef, cacheRef, resolvedRef }, pageIndex, promise, generation);
      return await promise;
    },
    [loadPageRef, queryRef],
  );

  return useMemo(() => ({ generationRef, cacheRef, resolvedRef, appendPendingRef, ensurePage }), [ensurePage]);
};

const useLoaderState = <TData>() => {
  const [pages, setPages] = useState<TData[][]>([]);
  const [totalCount, setTotalCount] = useState<number | undefined>();
  const [exhausted, setExhausted] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [isPlaceholderData, setIsPlaceholderData] = useState(false);
  const [isAppending, setIsAppending] = useState(false);
  const actions = useMemo<LoaderActions<TData>>(
    () => ({
      setPages,
      setTotalCount,
      setExhausted,
      setIsInitialLoading,
      setIsFetching,
      setIsPlaceholderData,
      setIsAppending,
    }),
    [],
  );
  return { pages, totalCount, exhausted, isInitialLoading, isFetching, isPlaceholderData, isAppending, actions };
};

/**
 * A query-key change keeps the previous rows as placeholderData until the new
 * page 0 arrives (keepPreviousData). Only the very first load (no prior rows)
 * blanks the body and sets isInitialLoading.
 */
const resetLoaderState = <TData>(actions: LoaderActions<TData>, keepPlaceholder: boolean) => {
  actions.setExhausted(false);
  actions.setIsAppending(false);
  if (keepPlaceholder) {
    actions.setIsFetching(true);
    actions.setIsPlaceholderData(true);
    return;
  }
  actions.setPages([]);
  actions.setTotalCount(undefined);
  actions.setIsInitialLoading(true);
  actions.setIsFetching(false);
  actions.setIsPlaceholderData(false);
};

const loadFirstPage = async <TData>(
  { fetcher, actions, queryRef }: LoaderContext<TData>,
  generation: number,
  hasLoadedRef: RefObject<boolean>,
) => {
  try {
    const result = await fetcher.ensurePage(0);
    if (generation !== fetcher.generationRef.current) {
      return;
    }
    actions.setPages([result.rows]);
    if (result.totalCount != null) {
      actions.setTotalCount(result.totalCount);
    }
    const done = isLastPage(result, 1, queryRef.current.pageSize);
    actions.setExhausted(done);
    hasLoadedRef.current = true;
    actions.setIsInitialLoading(false);
    actions.setIsFetching(false);
    actions.setIsPlaceholderData(false);
    // Prefetch-ahead: page 1 starts loading while the user views page 0.
    if (!done) {
      void fetcher.ensurePage(1);
    }
  } catch {
    // Safe to continue: a failed page 0 only clears the loading flags; the next query change or loadMore retries.
    if (generation === fetcher.generationRef.current) {
      actions.setIsInitialLoading(false);
      actions.setIsFetching(false);
    }
  }
};

interface FirstPageLoadOptions<TData> extends LoaderContext<TData> {
  enabled: boolean;
  isLoaderMode: boolean;
  queryKey: string;
  loadPageRef: RefObject<DataTablePageLoader<TData> | undefined>;
  setClientPages: Dispatch<SetStateAction<number>>;
}

/** Reset + initial load (page 0) + prefetch page 1 as soon as page 0 lands. */
const useFirstPageLoad = <TData>({
  enabled,
  isLoaderMode,
  queryKey,
  loadPageRef,
  setClientPages,
  fetcher,
  actions,
  queryRef,
}: FirstPageLoadOptions<TData>) => {
  /** True after the first successful page-0 settle — later query-key changes keep the previous rows (or an empty body) mounted. */
  const hasLoadedRef = useRef(false);
  const { generationRef, cacheRef, resolvedRef, appendPendingRef } = fetcher;

  useEffect(() => {
    setClientPages(1);
    if (!enabled || !loadPageRef.current) {
      return;
    }
    generationRef.current += 1;
    const generation = generationRef.current;
    cacheRef.current = new Map();
    resolvedRef.current = new Map();
    appendPendingRef.current = false;
    resetLoaderState(actions, hasLoadedRef.current);
    void loadFirstPage({ fetcher, actions, queryRef }, generation, hasLoadedRef);
  }, [
    enabled,
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- isLoaderMode flips when a loader is first supplied; that must restart page 0
    isLoaderMode,
    queryKey,
    fetcher,
    generationRef,
    cacheRef,
    resolvedRef,
    appendPendingRef,
    actions,
    queryRef,
    loadPageRef,
    setClientPages,
  ]);
};

/** Settles one fetched page into state and keeps one page ahead of the viewport. */
const appendLoadedPage = <TData>(
  { fetcher, actions, queryRef }: LoaderContext<TData>,
  nextPage: number,
  result: PageLoadResult<TData>,
) => {
  fetcher.appendPendingRef.current = false;
  actions.setIsAppending(false);
  actions.setPages((prev) => (prev.length === nextPage ? [...prev, result.rows] : prev));
  if (result.totalCount != null) {
    actions.setTotalCount(result.totalCount);
  }
  if (isLastPage(result, nextPage + 1, queryRef.current.pageSize)) {
    actions.setExhausted(true);
  } else {
    void fetcher.ensurePage(nextPage + 1);
  }
};

const appendFetchedPage = async <TData>(context: LoaderContext<TData>, nextPage: number, generation: number) => {
  const { fetcher, actions } = context;
  try {
    const result = await fetcher.ensurePage(nextPage);
    if (generation === fetcher.generationRef.current) {
      appendLoadedPage(context, nextPage, result);
    }
  } catch {
    // Safe to continue: a failed append clears the pending flag so the next loadMore retries.
    if (generation === fetcher.generationRef.current) {
      fetcher.appendPendingRef.current = false;
      actions.setIsAppending(false);
    }
  }
};

interface LoadMoreOptions<TData> extends LoaderContext<TData> {
  enabled: boolean;
  loadPageRef: RefObject<DataTablePageLoader<TData> | undefined>;
  pagesLoaded: number;
  exhausted: boolean;
  isInitialLoading: boolean;
}

const useLoadMore = <TData>({
  enabled,
  loadPageRef,
  pagesLoaded,
  exhausted,
  isInitialLoading,
  fetcher,
  actions,
  queryRef,
}: LoadMoreOptions<TData>) => {
  // Latest-value refs: the stable loadMore callback reads current state synchronously.
  const pagesLoadedRef = useRef(0);
  // oxlint-disable-next-line react/refs -- latest-value ref synced during render so async loaders and stable callbacks read current props
  pagesLoadedRef.current = pagesLoaded;
  const exhaustedRef = useRef(false);
  // oxlint-disable-next-line react/refs -- latest-value ref synced during render so async loaders and stable callbacks read current props
  exhaustedRef.current = exhausted;
  const { generationRef, appendPendingRef, resolvedRef } = fetcher;
  const initialLoadingRef = useRef(false);
  // oxlint-disable-next-line react/refs -- latest-value ref synced during render so async loaders and stable callbacks read current props
  initialLoadingRef.current = isInitialLoading;

  return useCallback(() => {
    const blocked = exhaustedRef.current || initialLoadingRef.current || appendPendingRef.current;
    if (!enabled || !loadPageRef.current || blocked) {
      return;
    }
    const generation = generationRef.current;
    const nextPage = pagesLoadedRef.current;
    appendPendingRef.current = true;

    // Prefetched and resolved — append synchronously, no tail skeleton.
    const resolved = resolvedRef.current.get(nextPage);
    if (resolved) {
      appendLoadedPage({ fetcher, actions, queryRef }, nextPage, resolved);
      return;
    }

    // Cache miss or prefetch still in flight — honest loading affordance.
    actions.setIsAppending(true);
    void appendFetchedPage({ fetcher, actions, queryRef }, nextPage, generation);
  }, [enabled, loadPageRef, fetcher, generationRef, appendPendingRef, resolvedRef, actions, queryRef]);
};

export const useInfiniteRows = <TData = unknown>({
  enabled,
  loadPage,
  pageSize,
  sorting,
  filters,
  columnFilters,
  globalFilter,
}: UseInfiniteRowsOptions<TData>): UseInfiniteRowsReturn<TData> => {
  const isLoaderMode = enabled && loadPage != null;

  // Latest loader without retriggering resets when an inline callback changes identity.
  const loadPageRef = useRef(loadPage);
  // oxlint-disable-next-line react/refs -- latest-value ref synced during render so async loaders and stable callbacks read current props
  loadPageRef.current = loadPage;

  // Any query-state change resets accumulation back to page one.
  const queryKey = useMemo(
    () => JSON.stringify({ sorting, filters, columnFilters, globalFilter, pageSize }),
    [sorting, filters, columnFilters, globalFilter, pageSize],
  );
  const queryRef = useRef<PageQuery>({ sorting, filters, columnFilters, globalFilter, pageSize });
  // oxlint-disable-next-line react/refs -- latest-value ref synced during render so async loaders and stable callbacks read current props
  queryRef.current = { sorting, filters, columnFilters, globalFilter, pageSize };

  // ---- Client mode ----
  const [clientPages, setClientPages] = useState(1);

  const loadMoreClient = useCallback(
    (maxRowCount: number) => {
      if (!enabled) {
        return;
      }
      setClientPages((prev) => (prev * pageSize >= maxRowCount ? prev : prev + 1));
    },
    [enabled, pageSize],
  );

  // ---- Loader mode ----
  const { pages, totalCount, exhausted, isInitialLoading, isFetching, isPlaceholderData, isAppending, actions } =
    useLoaderState<TData>();
  const fetcher = usePageFetcher(loadPageRef, queryRef);
  useFirstPageLoad({ enabled, isLoaderMode, queryKey, loadPageRef, setClientPages, fetcher, actions, queryRef });
  const rows = useMemo(() => pages.flat(), [pages]);
  const loadMore = useLoadMore({
    enabled,
    loadPageRef,
    pagesLoaded: pages.length,
    exhausted,
    isInitialLoading,
    fetcher,
    actions,
    queryRef,
  });

  return {
    isLoaderMode,
    rows,
    loadedPages: isLoaderMode ? pages.length : clientPages,
    totalCount,
    exhausted,
    isInitialLoading,
    isFetching,
    isPlaceholderData,
    isAppending,
    loadMore,
    loadMoreClient,
  };
};
