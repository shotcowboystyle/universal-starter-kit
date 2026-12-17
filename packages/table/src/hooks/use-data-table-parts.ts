/**
 * Building blocks of `useDataTable`: column normalization, the operator
 * filter, controlled-state adoption, URL sync, view actions, infinite state,
 * and the actions bundle. Each is one concern of the hook, kept here so the
 * hook itself only wires them together.
 */

import {
  getExpandedRowModel,
  getFacetedMinMaxValues,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getGroupedRowModel,
  getPaginationRowModel,
  getSortedRowModel,
} from '@tanstack/react-table';
import type {
  Table,
  ColumnDef,
  ColumnOrderState,
  ColumnPinningState,
  ColumnSizingState,
  ExpandedState,
  FilterFn,
  GroupingState,
  PaginationState,
  Row,
  TableOptions,
  TableState,
  VisibilityState,
} from '@tanstack/react-table';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import type {
  DataTableColumn,
  DataTableData,
  DataTableField,
  DataTableInfiniteState,
  DataTableState,
  ResolvedFilterField,
  RowAccumulator,
  TableFilter,
  TableSorting,
  UseDataTableReturn,
} from '../types';
import {
  applyFiltersToData,
  getFilterFieldType,
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- existing public guard name exported by utils/filterFields
  isFilterValueShape,
  resolveFilterFields,
} from '../utils/filter-fields';
import { applyFilterToValue } from '../utils/filter-utils';
import { moneyComparator } from '../utils/money';
import { accumulateRows } from '../utils/row-accumulator';
import { serializeTableState } from '../utils/url-state-utils';

import type { useInfiniteRows } from './use-infinite-rows';
import type { useTableFiltering } from './use-table-filtering';
import type { useTableSelection } from './use-table-selection';
import type { useTableSorting } from './use-table-sorting';
import type { useTableViews } from './use-table-views';

// ---- Column normalization ----

/**
 * TanStack sort for a `money` column: exact decimal-string ordering, so
 * "9.00" sorts below "10.00" (MPO-252).
 */
const moneySortingFn = <TData>(rowA: Row<TData>, rowB: Row<TData>, columnId: string): number =>
  moneyComparator(rowA.getValue(columnId), rowB.getValue(columnId));

// SAFETY: a nested `subRows` array on a row holds rows of the same shape; rows without one yield undefined
const readNestedSubRows = <TData>(originalRow: TData): TData[] | undefined =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- consumer row data has no parse boundary
  (originalRow as { subRows?: TData[] } | undefined)?.subRows;

const validWidth = (value: number | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const normalizeColumnWidths = <TData extends DataTableData>(column: ColumnDef<TData>): ColumnDef<TData> => {
  if ('columns' in column && column.columns) {
    const children = column.columns.map(normalizeColumnWidths);
    return children.some((child, index) => child !== column.columns?.[index])
      ? { ...column, columns: children }
      : column;
  }
  // SAFETY: every column handed to useDataTable is a DataTableColumn (ColumnDef plus the width aliases)
  const { width, minWidth, maxWidth } = column as DataTableColumn<TData>;
  const sizing: Pick<ColumnDef<TData>, 'size' | 'minSize' | 'maxSize'> = {};
  if (column.size === undefined && validWidth(width)) {
    sizing.size = width;
  }
  if (column.minSize === undefined && validWidth(minWidth)) {
    sizing.minSize = minWidth;
  }
  if (column.maxSize === undefined && validWidth(maxWidth)) {
    sizing.maxSize = maxWidth;
  }
  return Object.keys(sizing).length > 0 ? { ...column, ...sizing } : column;
};

// TanStack keys an id-less column by its accessorKey (dots folded to "_"),
// then by a string header; a seeded order must use that same key or the
// column falls behind every matched one.
export const columnOrderKey = <TData extends DataTableData>(column: ColumnDef<TData>, index: number): string => {
  if (column.id !== undefined && column.id !== '') {
    return column.id;
  }
  // SAFETY: accessorKey/header are read as unknown and narrowed below; nothing is assumed about their type
  const { accessorKey, header } = column as { accessorKey?: unknown; header?: unknown };
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- accessorKey is absent on accessorFn/display columns; only a non-empty string is a key
  if (typeof accessorKey === 'string' && accessorKey !== '') {
    return accessorKey.replaceAll('.', '_');
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- header may be a render function; only a non-empty string is a key
  if (typeof header === 'string' && header !== '') {
    return header;
  }
  return String(index);
};

/**
 * Map the package column aliases onto TanStack's per-column switches:
 * `sortable`/`filterable` were documented API but previously reached no
 * TanStack option, so `sortable: false` columns still rendered a live sort
 * header (caret, tab stop, aria-sort) — chrome asserting an interaction
 * the column declined (Axiom 6 HONEST STATE). Explicit TanStack props win.
 */
const normalizeColumn = <TData extends DataTableData>(inputColumn: ColumnDef<TData>): ColumnDef<TData> => {
  const column = normalizeColumnWidths(inputColumn);
  // SAFETY: the alias fields are optional and only compared against undefined / 'money'
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the DataTableColumn alias fields are not part of ColumnDef's type
  const { sortable, filterable, field } = column as {
    sortable?: boolean;
    filterable?: boolean;
    field?: DataTableField;
  };
  // A money column holds a decimal STRING, and TanStack's auto sort
  // would compare it as text — "9.00" above "10.00", silently wrong on
  // every amount column (MPO-252). Give it the exact comparator so
  // `sortable: true` is safe to turn on. An explicit sortingFn wins.
  const needsMoneySort = field === 'money' && column.sortingFn === undefined;
  if (sortable === undefined && filterable === undefined && !needsMoneySort) {
    return column;
  }
  const mapped: ColumnDef<TData> = { ...column };
  if (needsMoneySort) {
    mapped.sortingFn = moneySortingFn;
  }
  if (sortable !== undefined && column.enableSorting === undefined) {
    mapped.enableSorting = sortable;
  }
  if (filterable !== undefined && column.enableColumnFilter === undefined) {
    mapped.enableColumnFilter = filterable;
  }
  return mapped;
};

// ---- Column filter semantics ----

/**
 * Column-funnel filters store FilterValue objects ({operator, value}) —
 * interpret them with the shared operator semantics instead of TanStack's
 * string auto-filter (which stringifies objects).
 */
const makeOperatorFilterFn =
  <TData>(filterFields: ResolvedFilterField[]): FilterFn<TData> =>
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- TanStack hands column filter values through untyped; each branch narrows it
  (row: Row<TData>, columnId: string, filterValue: unknown) => {
    if (filterValue == null || filterValue === '') {
      return true;
    }
    // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- existing public guard name exported by utils/filterFields
    if (isFilterValueShape(filterValue)) {
      const type = getFilterFieldType(filterFields, columnId);
      return applyFilterToValue(row.getValue(columnId), filterValue, type === 'select' ? 'text' : type);
    }
    if (Array.isArray(filterValue)) {
      return filterValue.length === 0 || filterValue.includes(row.getValue(columnId));
    }
    return (
      String(row.getValue(columnId) ?? '')
        .toLowerCase()
        // oxlint-disable-next-line typescript/no-base-to-string -- remaining filter values are primitive search terms
        .includes(String(filterValue).toLowerCase())
    );
  };

// ---- Controlled-state adoption (keep-rows reconcile channel) ----

/**
 * Adopts INBOUND content changes in place — the no-remount alternative to
 * keying the table on a filter generation. Adoption is content-keyed (JSON)
 * against the last ADOPTED content, not live state, so internal chrome
 * changes (header sort clicks) are never fought; a same-content echo from
 * the outer surface is a no-op.
 */
const useAdoptControlled = <T>(value: T[] | undefined, adopt: (next: T[]) => void) => {
  const key = value === undefined ? undefined : JSON.stringify(value);
  const adoptedRef = useRef(key);
  useEffect(() => {
    if (key === undefined || adoptedRef.current === key) {
      return;
    }
    adoptedRef.current = key;
    // SAFETY: the key is JSON.stringify(value) from this render, so it parses back to T[]
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- round-trip of a value this hook serialized itself
    adopt(JSON.parse(key) as T[]);
  }, [key, adopt]);
};

/** Adoption resets the page to 0, matching a filter/sort change made through the table's own chrome. */
const resetPageIndex = (previous: PaginationState): PaginationState =>
  previous.pageIndex === 0 ? previous : { ...previous, pageIndex: 0 };

// ---- URL synchronization ----

type SetUrlState = (value: ReturnType<typeof serializeTableState>) => void;

type Filtering = ReturnType<typeof useTableFiltering>;
type Sorting = ReturnType<typeof useTableSorting>;
type Views = ReturnType<typeof useTableViews>;

interface UrlSyncState {
  pagination: PaginationState;
  sorting: Sorting['sorting'];
  filtering: Filtering;
  columnVisibility: VisibilityState;
  columnOrder: ColumnOrderState;
  columnSizing: ColumnSizingState;
  viewsHook: Views;
}

export const useUrlSync = (enabled: boolean, setUrlState: SetUrlState, sync: UrlSyncState) => {
  const { pagination, sorting, filtering, columnVisibility, columnOrder, columnSizing, viewsHook } = sync;
  const { columnFilters, globalFilter, advancedFilters } = filtering;
  const { views, activeViewId } = viewsHook;
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const currentState: Partial<DataTableState> = {
      pagination,
      sorting,
      columnFilters,
      globalFilter,
      columnVisibility,
      columnOrder,
      columnSizing,
      filters: advancedFilters,
      views,
      activeViewId,
    };
    // oxlint-disable-next-line react-doctor/no-pass-live-state-to-parent -- writes to the URL (an external store), not parent React state
    setUrlState(serializeTableState(currentState));
  }, [
    enabled,
    pagination,
    sorting,
    columnFilters,
    globalFilter,
    columnVisibility,
    columnOrder,
    columnSizing,
    advancedFilters,
    views,
    activeViewId,
    setUrlState,
  ]);
};

// ---- TanStack feature state ----

interface FeatureStateInput {
  enableRowExpansion: boolean;
  enableColumnPinning: boolean;
  enableGrouping: boolean;
  enableRowSelection: boolean;
  effectiveManualPagination: boolean;
  rowCount: number | undefined;
  pageCount: number | undefined;
  expanded: ExpandedState;
  setExpanded: Dispatch<SetStateAction<ExpandedState>>;
  columnPinning: ColumnPinningState;
  setColumnPinning: Dispatch<SetStateAction<ColumnPinningState>>;
  grouping: GroupingState;
  setGrouping: Dispatch<SetStateAction<GroupingState>>;
  selection: ReturnType<typeof useTableSelection>;
}

/**
 * Optional features only contribute state/handlers when enabled: an explicit
 * undefined would override TanStack's internal default updaters.
 */
export const featureTableOptions = <TData>(input: FeatureStateInput) => {
  const featureState: Partial<TableState> = {};
  const featureOptions: Partial<TableOptions<TData>> = {};
  if (input.enableRowExpansion) {
    featureState.expanded = input.expanded;
    featureOptions.onExpandedChange = input.setExpanded;
  }
  if (input.enableColumnPinning) {
    featureState.columnPinning = input.columnPinning;
    featureOptions.onColumnPinningChange = input.setColumnPinning;
  }
  if (input.enableGrouping) {
    featureState.grouping = input.grouping;
    featureOptions.onGroupingChange = input.setGrouping;
  }
  if (input.enableRowSelection) {
    featureState.rowSelection = input.selection.rowSelection;
    featureOptions.onRowSelectionChange = input.selection.setRowSelection;
  }
  if (input.effectiveManualPagination && input.rowCount != null) {
    featureOptions.rowCount = input.rowCount;
  }
  if (input.effectiveManualPagination && input.pageCount != null) {
    featureOptions.pageCount = input.pageCount;
  }
  return { featureState, featureOptions };
};

// ---- Row ids ----

export const rowIdOf = (row: DataTableData, index: number): string => {
  if ('id' in row && row.id != null) {
    return String(row.id);
  }
  return String(index);
};

// ---- Views ----

type ViewState = NonNullable<ReturnType<Views['loadView']>>;

const columnVisibilityOf = (view: ViewState): VisibilityState => {
  const visibility: VisibilityState = {};
  for (const col of Object.values(view.columns)) {
    visibility[col.id] = col.visible;
  }
  return visibility;
};

const columnSizingOf = (view: ViewState): ColumnSizingState => {
  const sizing: ColumnSizingState = {};
  for (const col of Object.values(view.columns)) {
    if (col.width !== undefined && col.width !== 0 && !Number.isNaN(col.width)) {
      sizing[col.id] = col.width;
    }
  }
  return sizing;
};

interface ViewActionsInput {
  viewsHook: Views;
  filtering: Filtering;
  sortingHook: Sorting;
  columnVisibility: VisibilityState;
  columnSizing: ColumnSizingState;
  columnOrder: ColumnOrderState;
  pagination: PaginationState;
  setPagination: Dispatch<SetStateAction<PaginationState>>;
  setColumnVisibility: Dispatch<SetStateAction<VisibilityState>>;
  setColumnSizing: Dispatch<SetStateAction<ColumnSizingState>>;
}

export const useViewActions = (input: ViewActionsInput) => {
  const { viewsHook, filtering, sortingHook, setPagination, setColumnVisibility, setColumnSizing } = input;
  const { columnVisibility, columnSizing, columnOrder, pagination } = input;
  const { advancedFilters, globalFilter } = filtering;
  const { sorting } = sortingHook;

  const saveView = useCallback(
    (name: string) => {
      viewsHook.saveView(name, {
        columnVisibility,
        columnSizing,
        columnOrder,
        filters: advancedFilters,
        sorting,
        pagination,
        globalFilter,
      });
    },
    [viewsHook, columnVisibility, columnSizing, columnOrder, advancedFilters, sorting, pagination, globalFilter],
  );

  const loadView = useCallback(
    (viewId: string) => {
      const view = viewsHook.loadView(viewId);
      if (!view) {
        return;
      }
      filtering.setFilters(view.filters);
      sortingHook.setSorting(view.sorting);
      setPagination({ pageIndex: view.pagination.pageIndex, pageSize: view.pagination.pageSize });
      filtering.setGlobalFilter(view.searchQuery ?? '');
      setColumnVisibility(columnVisibilityOf(view));
      setColumnSizing(columnSizingOf(view));
    },
    [viewsHook, filtering, sortingHook, setPagination, setColumnVisibility, setColumnSizing],
  );

  return { saveView, loadView };
};

// ---- Counts ----

interface PageCountInput {
  manualPagination: boolean;
  pageCount: number | undefined;
  rowCount: number | undefined;
  pageSize: number;
  filteredRowCount: number;
}

export const totalPagesOf = ({ manualPagination, pageCount, rowCount, pageSize, filteredRowCount }: PageCountInput) => {
  if (manualPagination && pageCount != null) {
    return pageCount;
  }
  return Math.ceil(manualPagination && rowCount != null ? rowCount / pageSize : filteredRowCount / pageSize);
};

type InfiniteRows = ReturnType<typeof useInfiniteRows>;

interface TotalCountInput {
  isLoaderMode: boolean;
  infiniteRows: InfiniteRows;
  manualPagination: boolean;
  rowCount: number | undefined;
  filteredRowCount: number;
}

/**
 * Total row count across all pages (post-filter; server total in manual /
 * loader modes). Consumed by the footer range summary and pagination chrome.
 */
export const resolveTotalCount = ({
  isLoaderMode,
  infiniteRows,
  manualPagination,
  rowCount,
  filteredRowCount,
}: TotalCountInput): number => {
  if (isLoaderMode) {
    return infiniteRows.totalCount ?? infiniteRows.rows.length;
  }
  return manualPagination && rowCount != null ? rowCount : filteredRowCount;
};

// ---- Infinite state ----

interface InfiniteViewInput {
  infiniteEnabled: boolean;
  isLoaderMode: boolean;
  infiniteRows: InfiniteRows;
  rowModelCount: number;
  pageSize: number;
}

/** The infinite-pagination state the table exposes; undefined outside `paginationMode="infinite"`. */
export const useInfiniteView = ({
  infiniteEnabled,
  isLoaderMode,
  infiniteRows,
  rowModelCount,
  pageSize,
}: InfiniteViewInput): DataTableInfiniteState | undefined => {
  const rowModelCountRef = useRef(rowModelCount);
  // oxlint-disable-next-line react/refs -- latest-value ref synced during render so the stable loadMore callback reads the current count
  rowModelCountRef.current = rowModelCount;

  const { loadMore: loadMoreRows, loadMoreClient } = infiniteRows;
  const loadMore = useCallback(() => {
    if (isLoaderMode) {
      loadMoreRows();
    } else {
      loadMoreClient(rowModelCountRef.current);
    }
  }, [isLoaderMode, loadMoreRows, loadMoreClient]);

  if (!infiniteEnabled) {
    return undefined;
  }
  const clientLoaded = infiniteRows.loadedPages * pageSize;
  return {
    visibleRowCount: isLoaderMode ? rowModelCount : Math.min(clientLoaded, rowModelCount),
    loadedPages: infiniteRows.loadedPages,
    totalCount: isLoaderMode ? infiniteRows.totalCount : rowModelCount,
    exhausted: isLoaderMode ? infiniteRows.exhausted : clientLoaded >= rowModelCount,
    isInitialLoading: infiniteRows.isInitialLoading,
    isAppending: infiniteRows.isAppending,
    loadMore,
  };
};

// ---- Actions ----

type Actions<TData extends DataTableData> = UseDataTableReturn<TData>['actions'] & {
  grouping?: GroupingState;
  setGrouping?: Dispatch<SetStateAction<GroupingState>>;
  clearSelection?: ReturnType<typeof useTableSelection>['clearSelection'];
  selectAll?: ReturnType<typeof useTableSelection>['selectAll'];
  setRowSelection?: ReturnType<typeof useTableSelection>['setRowSelection'];
};

type DefaultTableState = Required<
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

interface ActionsInput {
  filtering: Filtering;
  sortingHook: Sorting;
  viewsHook: Views;
  selection: ReturnType<typeof useTableSelection>;
  defaultTableState: DefaultTableState;
  viewActions: ReturnType<typeof useViewActions>;
  flags: Pick<
    FeatureStateInput,
    'enableRowExpansion' | 'enableColumnPinning' | 'enableGrouping' | 'enableRowSelection'
  >;
  grouping: GroupingState;
  setPagination: Dispatch<SetStateAction<PaginationState>>;
  setColumnVisibility: Dispatch<SetStateAction<VisibilityState>>;
  setColumnOrder: Dispatch<SetStateAction<ColumnOrderState>>;
  setColumnSizing: Dispatch<SetStateAction<ColumnSizingState>>;
  setExpanded: Dispatch<SetStateAction<ExpandedState>>;
  setColumnPinning: Dispatch<SetStateAction<ColumnPinningState>>;
  setGrouping: Dispatch<SetStateAction<GroupingState>>;
}

/** Puts every table setting back to its default and clears the enabled feature states. */
const resetTable = (input: ActionsInput) => {
  const { defaultTableState: defaults, filtering, sortingHook, viewsHook, selection, flags } = input;
  input.setPagination(defaults.pagination);
  sortingHook.setSorting(defaults.sorting);
  filtering.setColumnFilters(defaults.columnFilters);
  filtering.setGlobalFilter(defaults.globalFilter);
  input.setColumnVisibility(defaults.columnVisibility);
  input.setColumnOrder(defaults.columnOrder);
  input.setColumnSizing(defaults.columnSizing);
  filtering.setFilters(defaults.filters);
  viewsHook.setActiveViewId(defaults.activeViewId);
  if (flags.enableRowExpansion) {
    input.setExpanded({});
  }
  if (flags.enableColumnPinning) {
    input.setColumnPinning({ left: [], right: [] });
  }
  if (flags.enableGrouping) {
    input.setGrouping([]);
  }
  if (flags.enableRowSelection) {
    selection.clearSelection();
  }
};

export const buildActions = <TData extends DataTableData>(input: ActionsInput): Actions<TData> => {
  const { filtering, sortingHook, selection, flags, viewActions } = input;
  const actions: Actions<TData> = {
    setGlobalFilter: filtering.setGlobalFilter,
    setFilters: filtering.setFilters,
    addFilter: filtering.addFilter,
    updateFilter: filtering.updateFilter,
    removeFilter: filtering.removeFilter,
    clearFilters: filtering.clearFilters,
    setPagination: input.setPagination,
    setSorting: sortingHook.setSorting,
    toggleColumnVisibility: (columnId: string) => {
      input.setColumnVisibility((prev) => ({ ...prev, [columnId]: !prev[columnId] }));
    },
    setColumnOrder: input.setColumnOrder,
    setColumnSizing: input.setColumnSizing,
    saveView: viewActions.saveView,
    loadView: viewActions.loadView,
    resetToDefault: () => {
      resetTable(input);
    },
  };
  if (flags.enableRowExpansion) {
    actions.setExpanded = input.setExpanded;
  }
  if (flags.enableGrouping) {
    actions.grouping = input.grouping;
    actions.setGrouping = input.setGrouping;
  }
  if (flags.enableRowSelection) {
    actions.clearSelection = selection.clearSelection;
    actions.selectAll = selection.selectAll;
    actions.setRowSelection = selection.setRowSelection;
  }
  return actions;
};

// ---- Row models ----

interface RowModelInput {
  enableRowExpansion: boolean;
  enableGrouping: boolean;
  enableFiltering: boolean;
  manualFiltering: boolean;
  manualPagination: boolean;
  manualSorting: boolean;
}

/** The TanStack row-model getters (and manual flags) each feature switch turns on. */
export const rowModelOptions = <TData>(input: RowModelInput) => ({
  getExpandedRowModel: input.enableRowExpansion ? getExpandedRowModel<TData>() : undefined,
  getFilteredRowModel: input.manualFiltering ? undefined : getFilteredRowModel<TData>(),
  getPaginationRowModel: input.manualPagination ? undefined : getPaginationRowModel<TData>(),
  getSortedRowModel: input.manualSorting ? undefined : getSortedRowModel<TData>(),
  getGroupedRowModel: input.enableGrouping ? getGroupedRowModel<TData>() : undefined,
  getFacetedRowModel: input.enableFiltering ? getFacetedRowModel<TData>() : undefined,
  getFacetedUniqueValues: input.enableFiltering ? getFacetedUniqueValues<TData>() : undefined,
  getFacetedMinMaxValues: input.enableFiltering ? getFacetedMinMaxValues<TData>() : undefined,
  manualFiltering: input.manualFiltering,
  manualPagination: input.manualPagination,
  manualSorting: input.manualSorting,
});

// ---- Public state ----

interface CurrentStateInput {
  data: DataTableData[];
  columns: DataTableColumn[];
  pagination: PaginationState;
  totalRows: number;
  totalPages: number;
  canNextPage: boolean;
  canPreviousPage: boolean;
  sorting: Sorting['sorting'];
  filtering: Filtering;
  columnVisibility: VisibilityState;
  columnOrder: ColumnOrderState;
  columnSizing: ColumnSizingState;
  viewsHook: Views;
  infiniteRows: InfiniteRows;
  isLoading: boolean | undefined;
  isFetching: boolean | undefined;
  initialState: Partial<DataTableState> | undefined;
}

/** The state snapshot handed to `onStateChange` and returned as `state`. */
export const buildCurrentState = (input: CurrentStateInput): DataTableState => {
  const { filtering, viewsHook, infiniteRows, initialState } = input;
  return {
    data: input.data,
    columns: input.columns,
    pagination: {
      ...input.pagination,
      totalCount: input.totalRows,
      totalPages: input.totalPages,
      hasNextPage: input.canNextPage,
      hasPreviousPage: input.canPreviousPage,
    },
    sorting: input.sorting,
    filters: filtering.advancedFilters,
    columnFilters: filtering.columnFilters,
    globalFilter: filtering.globalFilter,
    columnVisibility: input.columnVisibility,
    columnOrder: input.columnOrder,
    columnSizing: input.columnSizing,
    views: viewsHook.views,
    activeViewId: viewsHook.activeViewId,
    isLoading: input.isLoading ?? initialState?.isLoading,
    // Subsequent query in flight — toolbar spinner, body stays mounted.
    // Infinite loader mode ORs its own keepPreviousData fetching flag.
    isFetching: input.isFetching ?? initialState?.isFetching ?? infiniteRows.isFetching,
    isPlaceholderData: infiniteRows.isPlaceholderData,
    // Carried through like isLoading so the root's error chrome is actually
    // reachable from the public API (DG-ST-01) — previously dropped here.
    error: initialState?.error,
  };
};

// ---- Row sets ----

/**
 * Advanced filters apply BEFORE TanStack so they work on any row-data key,
 * including hidden / non-column fields. Server-side tables (manualFiltering)
 * map the same filters to query params instead.
 */
export const usePreFilteredData = <TData extends DataTableData>(
  rows: TData[],
  manualFiltering: boolean,
  filters: TableFilter[],
  filterFields: ResolvedFilterField[],
) =>
  useMemo(
    () => (manualFiltering ? rows : applyFiltersToData(rows, filters, filterFields)),
    [rows, manualFiltering, filters, filterFields],
  );

/** The filtered and paginated row data the table exposes, once the row models have run. */
export const useRowOutputs = <TData extends DataTableData>(
  table: Table<TData>,
  rows: TData[],
  manualFiltering: boolean,
  manualPagination: boolean,
) => {
  const filteredData = useMemo(
    () => (manualFiltering ? rows : table.getFilteredRowModel().rows.map((row) => row.original)),
    [rows, table, manualFiltering],
  );
  const paginatedData = useMemo(
    () => (manualPagination ? filteredData : table.getPaginationRowModel().rows.map((row) => row.original)),
    [filteredData, table, manualPagination],
  );
  return { filteredData, paginatedData };
};

/**
 * TanStack getSubRows receives the ORIGINAL data object (not a Row), so
 * reading `.original` there always yielded undefined — every row reported
 * getCanExpand() === false and the expansion caret column never rendered.
 */
export const subRowsGetter = <TData>(getSubRows: ((row: TData) => TData[] | undefined) | undefined) =>
  getSubRows ? (originalRow: TData) => getSubRows(originalRow) : readNestedSubRows<TData>;

// ---- Hooks that keep the main hook free of closures ----

/**
 * The row-accumulator fold (MPO-250). It runs over the whole row set, before
 * the advanced filters and before TanStack's filter/sort/paginate models,
 * because a derived column like a running balance depends on every row before
 * it and would restart on page two otherwise. `order` (when given) is also the
 * order the rows reach the table in. Sorting on another column reorders for
 * display and does NOT refold; see the contract on RowAccumulator.
 */
export const useAccumulatedRows = <TData extends DataTableData, TAcc>(
  rows: TData[],
  rowAccumulator: RowAccumulator<TData, TAcc> | undefined,
) => useMemo(() => accumulateRows(rows, rowAccumulator), [rows, rowAccumulator]);

/** Filterable fields (visible columns + declared hidden fields) and the operator filter built on them. */
export const useFilterFields = <TData extends DataTableData>(
  columns: ColumnDef<TData>[],
  filterableFields: Parameters<typeof resolveFilterFields>[1],
) => {
  const filterFields = useMemo(
    () =>
      resolveFilterFields(
        // SAFETY: resolveFilterFields only reads id/accessorKey/header/type metadata, which is independent of TData
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- ColumnDef is invariant in TData; the metadata read is row-type agnostic
        columns as DataTableColumn[],
        filterableFields,
      ),
    [columns, filterableFields],
  );
  const operatorFilterFn = useMemo(() => makeOperatorFilterFn<TData>(filterFields), [filterFields]);
  return { filterFields, operatorFilterFn };
};

export const useNormalizedColumns = <TData extends DataTableData>(columns: ColumnDef<TData>[]) =>
  useMemo(() => columns.map((column) => normalizeColumn(column)), [columns]);

/** Adopts inbound filter/sort changes from `controlledState`, resetting the page like the table's own chrome does. */
export const useControlledAdoption = (
  controlledState: Partial<DataTableState> | undefined,
  filtering: Filtering,
  sortingHook: Sorting,
  setPagination: Dispatch<SetStateAction<PaginationState>>,
) => {
  useAdoptControlled(controlledState?.filters, (next: TableFilter[]) => {
    filtering.setFilters(next);
    setPagination(resetPageIndex);
  });
  useAdoptControlled(controlledState?.sorting, (next: TableSorting[]) => {
    sortingHook.setSorting(next);
    setPagination(resetPageIndex);
  });
};

/** Public onStateChange contract: notify the consumer after every commit. */
export const useStateChangeNotifier = (
  onStateChange: ((state: DataTableState) => void) | undefined,
  currentState: DataTableState,
) => {
  useEffect(() => {
    onStateChange?.(currentState);
  }, [currentState, onStateChange]);
};
