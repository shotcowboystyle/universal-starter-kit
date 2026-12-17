import { useSearchParams, useUrlState as useUrlStateFromRouter } from '@repo/router';
import { getCoreRowModel, useReactTable } from '@tanstack/react-table';
import type {
  ColumnDef,
  ColumnOrderState,
  ColumnPinningState,
  ColumnSizingState,
  ExpandedState,
  GroupingState,
  PaginationState,
  VisibilityState,
} from '@tanstack/react-table';
import { useCallback, useMemo, useState } from 'react';

import type { DataTableColumn, DataTableData, DataTableState, UseDataTableOptions, UseDataTableReturn } from '../types';
import { DEFAULT_PAGE_SIZE } from '../utils/pagination-defaults';
import { deserializeTableState, serializeTableState } from '../utils/url-state-utils';

import {
  buildActions,
  buildCurrentState,
  useAccumulatedRows,
  useControlledAdoption,
  useFilterFields,
  useNormalizedColumns,
  useStateChangeNotifier,
  columnOrderKey,
  featureTableOptions,
  resolveTotalCount,
  rowIdOf,
  rowModelOptions,
  subRowsGetter,
  totalPagesOf,
  useInfiniteView,
  usePreFilteredData,
  useRowOutputs,
  useUrlSync,
  useViewActions,
} from './use-data-table-parts';
import { useInfiniteRows } from './use-infinite-rows';
import { useTableFiltering } from './use-table-filtering';
import { useTableSelection } from './use-table-selection';
import { useTableSorting } from './use-table-sorting';
import { useTableViews } from './use-table-views';

const useUrlState: typeof useUrlStateFromRouter = useUrlStateFromRouter;

// URL State Strategy Interface

type UrlStateUpdate<T> = Partial<T> | ((prev: T) => Partial<T>) | T | ((prev: T) => T);

export interface UrlStateStrategy {
  getState: <T extends object>(defaultValue: T) => [T, (value: UrlStateUpdate<T>) => void];
  debounceMs?: number;
}

/** React Router's `useSearchParams` shape (only what the strategy uses). */
type ReactRouterSearchParamsHook = () => [URLSearchParams, (params: URLSearchParams) => void];
/** Next.js App Router's `useSearchParams` shape (only what the strategy uses). */
type NextSearchParamsHook = () => URLSearchParams;
/** Next.js App Router's `useRouter` shape (only what the strategy uses). */
type NextRouterHook = () => { replace: (href: string, options?: { scroll?: boolean }) => void };

const TABLE_STATE_PARAM = 'tableState';

const noopSetUrlState = (): undefined => undefined;

const readTableStateParam = <T>(serialized: string | null | undefined, defaultValue: T): T => {
  try {
    if (serialized == null || serialized === '') {
      return defaultValue;
    }
    // SAFETY: the param is written by this module's own updateUrl from a serialized table state
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- URL content is not schema-validated here; a malformed value falls back via the catch
    return JSON.parse(decodeURIComponent(serialized)) as T;
  } catch (error) {
    console.warn('Failed to parse table state from URL:', error);
    return defaultValue;
  }
};

const URL_UPDATE_FAILED = 'Failed to update URL with table state:';

// Default OneStack strategy
const createOneStackUrlStrategy = (debounceMs?: number): UrlStateStrategy => {
  const useOneStackUrlState = <T extends object>(defaultValue: T) => useUrlState(defaultValue, { debounceMs });
  return { getState: useOneStackUrlState, debounceMs };
};

/**
 * Shared URL-backed table state: parse once from `searchParams`, and write
 * updates back through `commit` (router-specific navigation).
 */
const useUrlTableState = <T extends object>(
  searchParams: URLSearchParams,
  defaultValue: T,
  commit: (params: URLSearchParams) => void,
): [T, (value: UrlStateUpdate<T>) => void] => {
  // oxlint-disable-next-line react/hook-use-state -- the URL is the source of truth; the parsed state is read once and never set locally
  const [state] = useState<T>(() => readTableStateParam(searchParams.get(TABLE_STATE_PARAM), defaultValue));

  const updateUrl = useCallback(
    (newState: UrlStateUpdate<T>) => {
      try {
        const newSearchParams = new URLSearchParams(searchParams);
        newSearchParams.set(TABLE_STATE_PARAM, encodeURIComponent(JSON.stringify(newState)));
        commit(newSearchParams);
      } catch (error) {
        console.warn(URL_UPDATE_FAILED, error);
      }
    },
    [searchParams, commit],
  );

  return [state, updateUrl];
};

// React Router strategy
const createReactRouterUrlStrategy = (
  useRouterSearchParams: ReactRouterSearchParamsHook,
  debounceMs?: number,
): UrlStateStrategy => {
  const useReactRouterUrlState = <T extends object>(defaultValue: T): [T, (value: UrlStateUpdate<T>) => void] => {
    const [searchParams, setSearchParams] = useRouterSearchParams();
    return useUrlTableState(searchParams, defaultValue, setSearchParams);
  };
  return { getState: useReactRouterUrlState, debounceMs };
};

// Next.js App Router strategy
const createNextJsAppRouterStrategy = (
  useNextSearchParams: NextSearchParamsHook,
  useNextRouter: NextRouterHook,
  debounceMs?: number,
): UrlStateStrategy => {
  const useNextJsUrlState = <T extends object>(defaultValue: T): [T, (value: UrlStateUpdate<T>) => void] => {
    const searchParams = useNextSearchParams();
    const router = useNextRouter();
    const commit = useCallback(
      (params: URLSearchParams) => {
        router.replace(`?${params.toString()}`, { scroll: false });
      },
      [router],
    );
    return useUrlTableState(searchParams, defaultValue, commit);
  };
  return { getState: useNextJsUrlState, debounceMs };
};

// Universal strategy (works everywhere)
const createUniversalUrlStrategy = (debounceMs?: number): UrlStateStrategy => {
  const useUniversalUrlState = <T extends object>(defaultValue: T): [T, (value: UrlStateUpdate<T>) => void] => {
    const [searchParams, setSearchParams] = useSearchParams();

    const state = useMemo<T>(() => {
      const serialized = searchParams[TABLE_STATE_PARAM];
      return readTableStateParam(Array.isArray(serialized) ? undefined : serialized, defaultValue);
      // oxlint-disable-next-line react-hooks/exhaustive-deps -- recompute only when the URL params change; defaultValue is a fresh object every render
    }, [searchParams]);

    const updateUrl = useCallback(
      (newState: UrlStateUpdate<T>) => {
        try {
          setSearchParams(
            { [TABLE_STATE_PARAM]: encodeURIComponent(JSON.stringify(newState)) },
            { replace: true, debounceMs },
          );
        } catch (error) {
          console.warn(URL_UPDATE_FAILED, error);
        }
      },
      [setSearchParams],
    );

    return [state, updateUrl];
  };
  return { getState: useUniversalUrlState, debounceMs };
};

// Strategy Factory

export const createUrlStrategy = {
  oneStack: createOneStackUrlStrategy,
  reactRouter: (useRouterSearchParams: ReactRouterSearchParamsHook, debounceMs?: number) =>
    createReactRouterUrlStrategy(useRouterSearchParams, debounceMs),
  nextJs: (useNextSearchParams: NextSearchParamsHook, useNextRouter: NextRouterHook, debounceMs?: number) =>
    createNextJsAppRouterStrategy(useNextSearchParams, useNextRouter, debounceMs),
  universal: createUniversalUrlStrategy,
  custom: (strategy: UrlStateStrategy) => strategy,
};

type TableStateDefaults = Required<
  Pick<
    DataTableState,
    | 'pagination'
    | 'sorting'
    | 'filters'
    | 'columnFilters'
    | 'globalFilter'
    | 'columnVisibility'
    | 'columnOrder'
    | 'columnSizing'
    | 'views'
  >
> &
  Pick<DataTableState, 'activeViewId'>;

interface TableUrlStateInput<TData extends DataTableData> {
  columns: ColumnDef<TData>[];
  initialState: UseDataTableOptions<TData>['initialState'];
  syncWithUrl: boolean;
  urlStrategy: UrlStateStrategy | undefined;
  urlDebounceMs: number;
}

/** Default table state plus the URL-backed state (when `syncWithUrl`) it is seeded from. */
const useTableUrlState = <TData extends DataTableData>({
  columns,
  initialState,
  syncWithUrl,
  urlStrategy,
  urlDebounceMs,
}: TableUrlStateInput<TData>) => {
  const defaultTableState: TableStateDefaults = {
    pagination: { pageIndex: 0, pageSize: DEFAULT_PAGE_SIZE },
    sorting: [],
    filters: [],
    columnFilters: [],
    globalFilter: '',
    columnVisibility: {},
    columnOrder: columns.map((column, index) => columnOrderKey(column, index)),
    columnSizing: {},
    views: [],
    ...initialState,
  };
  const urlStateStrategy = urlStrategy ?? createUrlStrategy.oneStack(urlDebounceMs);
  const [urlState, setUrlState] = syncWithUrl
    ? urlStateStrategy.getState(serializeTableState(defaultTableState))
    : [serializeTableState(defaultTableState), noopSetUrlState];
  const deserializedState = useMemo(() => deserializeTableState(urlState), [urlState]);
  const restored = deserializedState;
  const defaults = defaultTableState;
  /** Each setting as restored from the URL, else its default. */
  const seeded = {
    filters: restored.filters ?? defaults.filters,
    columnFilters: restored.columnFilters ?? defaults.columnFilters,
    globalFilter: restored.globalFilter ?? defaults.globalFilter,
    sorting: restored.sorting ?? defaults.sorting,
    views: restored.views ?? defaults.views,
    activeViewId: restored.activeViewId ?? defaults.activeViewId,
    pagination: restored.pagination ?? defaults.pagination,
    columnVisibility: restored.columnVisibility ?? defaults.columnVisibility,
    columnOrder: restored.columnOrder ?? defaults.columnOrder,
    columnSizing: restored.columnSizing ?? defaults.columnSizing,
  };
  return { defaultTableState, setUrlState, seeded };
};

/** Column visibility, order, and sizing, seeded from the URL state or the defaults. */
const useColumnState = (seeded: Pick<TableStateDefaults, 'columnVisibility' | 'columnOrder' | 'columnSizing'>) => {
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(seeded.columnVisibility);
  const [columnOrder, setColumnOrder] = useState<ColumnOrderState>(seeded.columnOrder);
  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>(seeded.columnSizing);
  return { columnVisibility, setColumnVisibility, columnOrder, setColumnOrder, columnSizing, setColumnSizing };
};

type TableOptions<TData extends DataTableData> = UseDataTableOptions<TData> & { urlStrategy?: UrlStateStrategy };

/** The independent pieces of table state: filtering, sorting, views, pagination, columns, and optional features. */
const useTableFeatures = <TData extends DataTableData>(options: TableOptions<TData>) => {
  const {
    columns = [],
    initialState,
    controlledState,
    syncWithUrl = false,
    urlDebounceMs = 500,
    urlStrategy,
    manualFiltering = false,
    manualSorting = false,
    enableFiltering = true,
    enableSorting = true,
  } = options;
  const { defaultTableState, setUrlState, seeded } = useTableUrlState({
    columns,
    initialState,
    syncWithUrl,
    urlStrategy,
    urlDebounceMs,
  });
  const filtering = useTableFiltering({
    enableFiltering,
    manualFiltering,
    initialFilters: seeded.filters,
    initialColumnFilters: seeded.columnFilters,
    initialGlobalFilter: seeded.globalFilter,
  });
  const sortingHook = useTableSorting({ enableSorting, manualSorting, initialSorting: seeded.sorting });
  const viewsHook = useTableViews({ initialViews: seeded.views, initialActiveViewId: seeded.activeViewId });
  const [pagination, setPagination] = useState<PaginationState>(seeded.pagination);
  useControlledAdoption(controlledState, filtering, sortingHook, setPagination);

  return {
    defaultTableState,
    setUrlState,
    filtering,
    sortingHook,
    viewsHook,
    pagination,
    setPagination,
    columnState: useColumnState(seeded),
    selection: useTableSelection(),
  };
};

type Features<TData extends DataTableData> = ReturnType<typeof useTableFeatures<TData>>;

/** Optional-feature state (expansion, grouping, pinning), only read when its feature is enabled. */
const useOptionalFeatureState = () => {
  const [expanded, setExpanded] = useState<ExpandedState>({});
  const [grouping, setGrouping] = useState<GroupingState>([]);
  const [columnPinning, setColumnPinning] = useState<ColumnPinningState>({ left: [], right: [] });
  return { expanded, setExpanded, grouping, setGrouping, columnPinning, setColumnPinning };
};

/** The row set the table reads: infinite loader rows or the data prop, folded and pre-filtered. */
const useTableRows = <TData extends DataTableData>(options: TableOptions<TData>, features: Features<TData>) => {
  const {
    data = [],
    columns = [],
    syncWithUrl = false,
    manualFiltering = false,
    manualPagination = false,
    manualSorting = false,
    filterableFields,
    paginationMode = 'pages',
    loadPage,
    rowAccumulator,
  } = options;
  const { filtering, sortingHook, pagination, columnState } = features;

  // ---- Infinite pagination (paginationMode="infinite") ----

  const infiniteEnabled = paginationMode === 'infinite';
  const isLoaderMode = infiniteEnabled && loadPage != null;
  const infiniteRows = useInfiniteRows<TData>({
    enabled: infiniteEnabled,
    loadPage,
    pageSize: pagination.pageSize,
    sorting: sortingHook.sorting,
    filters: filtering.advancedFilters,
    columnFilters: filtering.columnFilters,
    globalFilter: filtering.globalFilter,
  });

  // Loader mode: accumulated pages replace the data prop; rows arrive
  // pre-filtered/sorted, so manual modes are forced on. In infinite mode the
  // pagination row model is never applied (rows accumulate instead of slice).
  const { rows: accumulatedData, total: foldTotal } = useAccumulatedRows(
    isLoaderMode ? infiniteRows.rows : data,
    rowAccumulator,
  );
  const manualFilteringOn = manualFiltering || isLoaderMode;
  const { filterFields, operatorFilterFn } = useFilterFields(columns, filterableFields);
  const preFilteredData = usePreFilteredData(
    accumulatedData,
    manualFilteringOn,
    filtering.advancedFilters,
    filterFields,
  );
  useUrlSync(syncWithUrl, features.setUrlState, {
    pagination,
    sorting: sortingHook.sorting,
    filtering,
    columnVisibility: columnState.columnVisibility,
    columnOrder: columnState.columnOrder,
    columnSizing: columnState.columnSizing,
    viewsHook: features.viewsHook,
  });

  return {
    infiniteEnabled,
    isLoaderMode,
    infiniteRows,
    accumulatedData,
    foldTotal,
    filterFields,
    operatorFilterFn,
    preFilteredData,
    manual: {
      filtering: manualFilteringOn,
      sorting: manualSorting || isLoaderMode,
      pagination: manualPagination || infiniteEnabled,
    },
  };
};

type Rows<TData extends DataTableData> = ReturnType<typeof useTableRows<TData>>;

/** The configured TanStack table over the pre-filtered rows. */
const useConfiguredTable = <TData extends DataTableData>(
  options: TableOptions<TData>,
  features: Features<TData>,
  optional: ReturnType<typeof useOptionalFeatureState>,
  rows: Rows<TData>,
) => {
  const {
    columns = [],
    enableSorting = true,
    enableFiltering = true,
    enableColumnVisibility = true,
    enableColumnResizing = false,
    enableGlobalSearch = true,
    enableRowExpansion = false,
    getSubRows,
    enableColumnPinning = false,
    enableGrouping = false,
    enableRowSelection = false,
    rowCount,
    pageCount,
  } = options;
  const { filtering, sortingHook, columnState, selection } = features;
  const normalizedColumns = useNormalizedColumns(columns);
  const { featureState, featureOptions } = featureTableOptions<TData>({
    enableRowExpansion,
    enableColumnPinning,
    enableGrouping,
    enableRowSelection,
    effectiveManualPagination: rows.manual.pagination,
    rowCount,
    pageCount,
    selection,
    ...optional,
  });

  // oxlint-disable-next-line react/incompatible-library -- TanStack Table returns non-memoizable functions; the compiler skips this hook by design
  return useReactTable<TData>({
    data: rows.preFilteredData,
    columns: normalizedColumns,
    defaultColumn: { filterFn: rows.operatorFilterFn },
    getCoreRowModel: getCoreRowModel(),
    getSubRows: subRowsGetter(getSubRows),
    getRowId: rowIdOf,

    state: {
      pagination: features.pagination,
      sorting: sortingHook.sorting,
      columnFilters: filtering.columnFilters,
      globalFilter: filtering.globalFilter,
      columnVisibility: columnState.columnVisibility,
      columnOrder: columnState.columnOrder,
      columnSizing: columnState.columnSizing,
      ...featureState,
    },

    onPaginationChange: features.setPagination,
    onSortingChange: sortingHook.setSorting,
    onColumnFiltersChange: filtering.setColumnFilters,
    onGlobalFilterChange: filtering.setGlobalFilter,
    onColumnVisibilityChange: columnState.setColumnVisibility,
    onColumnOrderChange: columnState.setColumnOrder,
    onColumnSizingChange: columnState.setColumnSizing,
    ...featureOptions,

    ...rowModelOptions<TData>({
      enableRowExpansion,
      enableGrouping,
      enableFiltering,
      manualFiltering: rows.manual.filtering,
      manualPagination: rows.manual.pagination,
      manualSorting: rows.manual.sorting,
    }),

    columnResizeMode: 'onChange',

    enableSorting,
    enableMultiSort: true,
    enableColumnFilters: enableFiltering,
    enableGlobalFilter: enableGlobalSearch,
    enableHiding: enableColumnVisibility,
    enableColumnResizing,
    enableRowSelection,
  });
};

export const useDataTable = <TData extends DataTableData = DataTableData>(
  options: TableOptions<TData> = {},
): UseDataTableReturn<TData> => {
  const {
    data = [],
    columns = [],
    initialState,
    onStateChange,
    enableRowExpansion = false,
    enableColumnPinning = false,
    enableGrouping = false,
    enableRowSelection = false,
    rowCount,
    pageCount,
    isLoading: isLoadingProp,
    isFetching: isFetchingProp,
  } = options;
  const features = useTableFeatures(options);
  const optional = useOptionalFeatureState();
  const rows = useTableRows(options, features);
  const table = useConfiguredTable(options, features, optional, rows);
  const { filtering, sortingHook, viewsHook, pagination, columnState } = features;
  const { infiniteRows, manual } = rows;

  const viewActions = useViewActions({
    viewsHook,
    filtering,
    sortingHook,
    columnVisibility: columnState.columnVisibility,
    columnSizing: columnState.columnSizing,
    columnOrder: columnState.columnOrder,
    pagination,
    setPagination: features.setPagination,
    setColumnVisibility: columnState.setColumnVisibility,
    setColumnSizing: columnState.setColumnSizing,
  });

  // ---- Computed values ----

  const filteredRowCount = table.getFilteredRowModel().rows.length;
  const { filteredData, paginatedData } = useRowOutputs(
    table,
    rows.accumulatedData,
    manual.filtering,
    manual.pagination,
  );
  const totalPages = totalPagesOf({
    manualPagination: manual.pagination,
    pageCount,
    rowCount,
    pageSize: pagination.pageSize,
    filteredRowCount,
  });
  const totalRows = resolveTotalCount({
    isLoaderMode: rows.isLoaderMode,
    infiniteRows,
    manualPagination: manual.pagination,
    rowCount,
    filteredRowCount,
  });

  // Final row-model count (post filter/sort/group/expand): the slicing +
  // exhaustion base for client mode; loader mode reveals everything loaded.
  const infinite = useInfiniteView({
    infiniteEnabled: rows.infiniteEnabled,
    isLoaderMode: rows.isLoaderMode,
    infiniteRows,
    rowModelCount: table.getRowModel().rows.length,
    pageSize: pagination.pageSize,
  });

  const actions = buildActions<TData>({
    filtering,
    sortingHook,
    viewsHook,
    selection: features.selection,
    defaultTableState: features.defaultTableState,
    viewActions,
    flags: { enableRowExpansion, enableColumnPinning, enableGrouping, enableRowSelection },
    grouping: optional.grouping,
    setPagination: features.setPagination,
    setColumnVisibility: columnState.setColumnVisibility,
    setColumnOrder: columnState.setColumnOrder,
    setColumnSizing: columnState.setColumnSizing,
    setExpanded: optional.setExpanded,
    setColumnPinning: optional.setColumnPinning,
    setGrouping: optional.setGrouping,
  });

  const computed = {
    filteredData,
    paginatedData,
    totalPages,
    totalRows,
    hasActiveFilters: filtering.hasActiveFilters,
    activeFilterCount: filtering.activeFilterCount,
    filterFields: rows.filterFields,
    infinite,
    // The fold read once at the end — a footer cell renders it through
    // useDataTableState() (MPO-250).
    foldTotal: rows.foldTotal,
  };

  const currentState = buildCurrentState({
    data,
    // SAFETY: DataTableState stores the column defs untyped by row; TData only narrows the accessor keys
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- ColumnDef is invariant in TData; consumers read the defs row-type agnostically
    columns: columns as DataTableColumn[],
    pagination,
    totalRows,
    totalPages,
    canNextPage: table.getCanNextPage(),
    canPreviousPage: table.getCanPreviousPage(),
    sorting: sortingHook.sorting,
    filtering,
    columnVisibility: columnState.columnVisibility,
    columnOrder: columnState.columnOrder,
    columnSizing: columnState.columnSizing,
    viewsHook,
    infiniteRows,
    isLoading: isLoadingProp,
    isFetching: isFetchingProp,
    initialState,
  });

  useStateChangeNotifier(onStateChange, currentState);

  return { table, state: currentState, actions, computed };
};
