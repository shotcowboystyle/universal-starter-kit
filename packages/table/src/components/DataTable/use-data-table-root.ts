import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react';
import { useResolvedKnobs } from '@repo/theme';
import { useDirection } from '@repo/ui';
import type { HeaderGroup, Row, Table } from '@tanstack/react-table';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useMedia } from 'tamagui';

import { useDataTable } from '../../hooks/use-data-table';
import type { DataTableData, DataTableProps } from '../../types';

import { dataTableChrome, resolveDataTableIntent } from './data-table-chrome';

/** Props only the table state consumes; the roots never read them, so they stay out of the host element's rest props. */
const TABLE_ONLY_KEYS = new Set([
  'initialState',
  'controlledState',
  'onStateChange',
  'isLoading',
  'isFetching',
  'syncWithUrl',
  'urlDebounceMs',
  'urlStrategy',
  'manualFiltering',
  'manualPagination',
  'manualSorting',
  'filterableFields',
  'paginationMode',
  'loadPage',
  'rowAccumulator',
  'enableColumnVisibility',
  'getSubRows',
  'rowCount',
  'pageCount',
]);

type TableOnlyKey =
  | 'initialState'
  | 'controlledState'
  | 'onStateChange'
  | 'isLoading'
  | 'isFetching'
  | 'syncWithUrl'
  | 'urlDebounceMs'
  | 'urlStrategy'
  | 'manualFiltering'
  | 'manualPagination'
  | 'manualSorting'
  | 'filterableFields'
  | 'paginationMode'
  | 'loadPage'
  | 'rowAccumulator'
  | 'enableColumnVisibility'
  | 'getSubRows'
  | 'rowCount'
  | 'pageCount';

/** The root's props minus the table-only options handled by `useDataTableRootTable`. */
export const omitTableOnlyProps = <P extends object, K extends keyof P = never>(
  props: P,
  extraKeys: readonly K[] = [],
): Omit<P, K | TableOnlyKey> =>
  // SAFETY: only keys named in TableOnlyKey / extraKeys are removed, which is exactly what Omit<P, K | TableOnlyKey> describes
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Object.fromEntries widens to a string-keyed record; see SAFETY above
  Object.fromEntries(
    Object.entries(props).filter(([key]) => !TABLE_ONLY_KEYS.has(key) && !extraKeys.some((extra) => extra === key)),
  ) as Omit<P, K | TableOnlyKey>;

/**
 * The table state behind a DataTable root, built from the root's props. The
 * pass-through options (URL sync, manual modes, pagination, accumulator, ...)
 * and their defaults live here so web and native roots do not each restate
 * them. `enableKeyboardNavigation` overrides the prop (native: always off).
 */
// oxlint-disable-next-line eslint/complexity -- the branches are option defaults of one TanStack config
export const useDataTableRootTable = <TData extends DataTableData>(
  props: DataTableProps<TData>,
  overrides: { enableKeyboardNavigation?: boolean } = {},
) => {
  const {
    data,
    columns,
    initialState,
    controlledState,
    onStateChange,
    syncWithUrl = false,
    urlDebounceMs = 500,
    urlStrategy,
    manualFiltering = false,
    manualPagination = false,
    manualSorting = false,
    enableFiltering = true,
    filterableFields,
    enableSorting = true,
    enablePagination = true,
    paginationMode = 'pages',
    loadPage,
    rowAccumulator,
    enableColumnVisibility = true,
    enableColumnOrdering = false,
    enableColumnResizing = false,
    columnLayout = 'equal',
    enableGlobalSearch = true,
    enableViews = false,
    enableVirtualization = false,
    virtualizationHeight,
    virtualizationOverscan = 5,
    enableRowExpansion = false,
    getSubRows,
    renderSubComponent,
    enableColumnPinning = false,
    maxPinnedColumns = 3,
    enableGrouping = false,
    enableKeyboardNavigation = false,
    enableRowSelection = false,
    rowCount,
    pageCount,
    isLoading,
    isFetching,
  } = props;
  return useDataTable<TData>({
    data,
    columns,
    initialState,
    controlledState,
    onStateChange,
    syncWithUrl,
    urlDebounceMs,
    urlStrategy,
    manualFiltering,
    manualPagination,
    manualSorting,
    enableFiltering,
    filterableFields,
    enableSorting,
    enablePagination,
    paginationMode,
    loadPage,
    rowAccumulator,
    enableColumnVisibility,
    enableColumnOrdering,
    enableColumnResizing,
    columnLayout,
    enableGlobalSearch,
    enableViews,
    enableVirtualization,
    virtualizationHeight,
    virtualizationOverscan,
    enableRowExpansion,
    getSubRows,
    renderSubComponent,
    enableColumnPinning,
    maxPinnedColumns,
    enableGrouping,
    enableKeyboardNavigation: overrides.enableKeyboardNavigation ?? enableKeyboardNavigation,
    enableRowSelection,
    rowCount,
    pageCount,
    isLoading,
    isFetching,
  });
};

interface DataTableRootChromeOptions {
  layout: NonNullable<DataTableProps['layout']>;
  compact: boolean;
  accent?: boolean;
  error?: boolean;
  warning?: boolean;
  success?: boolean;
}

/** Resolved responsive layout + knob-derived chrome shared by the web and native roots. */
export const useDataTableRootChrome = ({
  layout,
  compact,
  accent,
  error,
  warning,
  success,
}: DataTableRootChromeOptions) => {
  const { t } = useTranslation();
  const { sm } = useMedia();
  // Resolved responsive layout: cards below `$sm` (W11 compact class) unless
  // pinned via the `layout` prop. Same table state drives both layouts.
  const showList = layout === 'list';
  const showCards = !showList && (layout === 'cards' || (layout === 'auto' && !sm));
  const intent = resolveDataTableIntent({ accent, error, warning, success });
  const { knobProps, disabledState } = useResolvedKnobs({
    intent,
    component: 'DataTable',
    compact,
  });
  const chrome = dataTableChrome(knobProps.sizeToken);
  return { t, sm, showList, showCards, knobProps, disabledState, chrome };
};

/**
 * Collapsed expand-caret points toward inline-end, so it mirrors in RTL via
 * glyph swap (useDirection, Axiom 15); rotation sign flips so expanded still
 * points down.
 */
export const useExpandCaret = () => {
  const isRTL = useDirection() === 'rtl';
  return {
    ExpandCaretIcon: isRTL ? CaretLeftIcon : CaretRightIcon,
    expandedCaretRotation: isRTL ? 'rotate(-90deg)' : 'rotate(90deg)',
  };
};

interface DisplayRowsInput<TData extends DataTableData> {
  table: Table<TData>;
  state: { isFetching?: boolean; isPlaceholderData?: boolean; isLoading?: boolean };
  infinite?: { visibleRowCount: number; isAppending?: boolean; isInitialLoading?: boolean };
}

/**
 * The rows to paint: infinite mode reveals accumulated pages only, and the
 * last non-empty rows stay on screen while a query is in flight with none yet.
 */
export const useDisplayRows = <TData extends DataTableData>({ table, state, infinite }: DisplayRowsInput<TData>) => {
  const headerGroups: HeaderGroup<TData>[] = table.getHeaderGroups();
  const rowModelRows = table.getRowModel().rows;
  // Infinite mode reveals accumulated pages only; loader mode's row model is
  // already just the accumulated rows, so the slice is a no-op there.
  const tableRows: Row<TData>[] = infinite ? rowModelRows.slice(0, infinite.visibleRowCount) : rowModelRows;
  const heldRowsRef = useRef(tableRows);
  if (tableRows.length > 0) {
    // oxlint-disable-next-line react/refs -- keep-previous-rows: the render-phase write is idempotent for a given row model
    heldRowsRef.current = tableRows;
  }
  const stateInFlight = state.isFetching === true || state.isPlaceholderData === true || state.isLoading === true;
  const infiniteInFlight = infinite?.isAppending === true || infinite?.isInitialLoading === true;
  const queryInFlight = stateInFlight || infiniteInFlight;
  // oxlint-disable-next-line react/refs -- keep-previous-rows: hold the last non-empty rows while a query is in flight
  const holdPreviousRows = tableRows.length === 0 && queryInFlight && heldRowsRef.current.length > 0;
  // oxlint-disable-next-line react/refs -- keep-previous-rows: hold the last non-empty rows while a query is in flight
  const displayRows = holdPreviousRows ? heldRowsRef.current : tableRows;
  return { headerGroups, tableRows, displayRows, queryInFlight };
};
