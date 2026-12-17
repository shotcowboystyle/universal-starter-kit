/**
 * The DataTable root's rendered tree: async states, toolbar and chips, the
 * list / cards / grid body, the infinite tail, bulk bar, add-row button and
 * pagination footer. Plain builders over the shared GridModel + ViewModel.
 */

import { PlusIcon } from '@phosphor-icons/react';
import { Button } from '@repo/forms';
import { Table } from '@repo/table-primitives';
import { AsyncBoundary } from '@repo/ui';
import type React from 'react';
import { Text, View, isWeb } from 'tamagui';
import type { TamaguiElement } from 'tamagui';

import type { BulkAction, DataTableData, DataTableProps } from '../../types';
import { bidiIsolate, withInterp } from '../../utils/with-interp';
import { DataTableBulkActions } from '../DataTableBulkActions';
import { DataTableFilterChips } from '../DataTableFilterChips';
import { DataTablePagination } from '../DataTablePagination';
import { DataTableCardToolbar, DataTableToolbar } from '../DataTableToolbar';

import { DataTableContext } from './data-table-context';
import { DataTableStateContext } from './data-table-state-context';
import type { DataTableStateContextValue } from './data-table-state-context';
import { DataTableCardControls, DataTableCardSortControl } from './DataTableCardControls';
import type { CardFilterColumn } from './DataTableCardControls';
import { DataTableDocumentList } from './DataTableDocumentList';
import { DataTableInfiniteTail } from './DataTableInfiniteTail';
import { DataTableMobileCards } from './DataTableMobileCards';
import { renderTableBody, renderTableFoot } from './grid-body';
import { renderTableHead } from './grid-header';
import type { GridModel } from './grid-model';
import { CURSOR_NOT_ALLOWED } from './root-helpers';
import type { useDataTableRootChrome, useDataTableRootTable } from './use-data-table-root';

type RootTable<TData extends DataTableData> = ReturnType<typeof useDataTableRootTable<TData>>;

/** What the root view needs beyond the grid model (props, resolved table state, handlers). */
export interface ViewModel<TData extends DataTableData> {
  /** Host rest props (table-only options already removed). */
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- spreadable host-prop bag: its keys are the underlying Tamagui element's props
  hostProps: Record<string, unknown>;
  className: string | undefined;
  ariaDescribedBy: string | undefined;
  children: React.ReactNode;
  disabledState: ReturnType<typeof useDataTableRootChrome>['disabledState'];
  resolvedSize: 'sm' | 'md' | 'lg';
  stateContextValue: DataTableStateContextValue<TData>;
  state: RootTable<TData>['state'];
  actions: RootTable<TData>['actions'];
  infinite: RootTable<TData>['computed']['infinite'];
  onRetry: (() => void) | undefined;

  // toolbar + pagination
  enableViews: boolean;
  enableGlobalSearch: boolean;
  enableSorting: boolean;
  enablePagination: boolean;
  renderToolbar: DataTableProps<TData>['renderToolbar'];
  renderPagination: DataTableProps<TData>['renderPagination'];
  pageSizeOptions: number[] | undefined;
  defaultCardToolbar: boolean;
  hasCardSort: boolean;
  cardFilterColumns: CardFilterColumn[];

  // layout
  showList: boolean;
  showCards: boolean;
  bulkBarPlacement: 'top' | 'bottom';
  resolvedBulkActions: BulkAction<TData>[];
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  handleGridKeyDown: (event: React.KeyboardEvent) => void;

  // rows
  tableData: TData[];
  maxRows: number | undefined;
  showAddRow: boolean;
  onAddRow: () => void;
  onDeleteRow: (rowIndex: number) => void;
}

// ---- Toolbar + pagination ----

// oxlint-disable-next-line typescript/promise-function-async -- returns a ReactNode; React 19's ReactNode union includes Promise
const renderToolbarComponent = <TData extends DataTableData>(g: GridModel<TData>, v: ViewModel<TData>) => {
  const { state, actions } = v;
  const { knobProps } = g;
  const { setGlobalFilter: handleGlobalFilterChange, clearFilters: handleClearFilters } = actions;
  const { saveView: handleSaveView, loadView: handleLoadView } = actions;
  if (v.renderToolbar) {
    return v.renderToolbar({
      globalFilter: state.globalFilter ?? '',
      onGlobalFilterChange: actions.setGlobalFilter,
      onClearFilters: actions.clearFilters,
      onSaveView: actions.saveView,
      onLoadView: actions.loadView,
      views: state.views,
      activeViewId: state.activeViewId,
      size: knobProps.sizeToken,
      compact: g.isCompact,
      isFetching: Boolean(state.isFetching),
    });
  }

  const ToolbarComponent = v.defaultCardToolbar ? DataTableCardToolbar : DataTableToolbar;
  return (
    <ToolbarComponent
      globalFilter={state.globalFilter ?? ''}
      onGlobalFilterChange={handleGlobalFilterChange}
      onClearFilters={handleClearFilters}
      customActions={
        v.defaultCardToolbar && v.hasCardSort ? (
          <DataTableCardSortControl
            table={g.table}
            compact={g.isCompact}
            disabled={g.disabled}
            contained
          />
        ) : undefined
      }
      activeFilterCount={g.table.getState().columnFilters?.length ?? 0}
      onSaveView={handleSaveView}
      onLoadView={handleLoadView}
      views={state.views}
      activeViewId={state.activeViewId}
      enableViews={v.enableViews}
      enableGlobalSearch={v.enableGlobalSearch}
      enableFiltering={g.enableFiltering}
      size={knobProps.sizeToken}
      compact={g.isCompact}
      isFetching={Boolean(state.isFetching)}
    />
  );
};

// oxlint-disable-next-line typescript/promise-function-async -- returns a ReactNode; React 19's ReactNode union includes Promise
const renderPaginationComponent = <TData extends DataTableData>(v: ViewModel<TData>) => {
  const pageSizeOptions = v.pageSizeOptions ?? [10, 20, 50, 100];
  const handlePaginationChange = v.actions.setPagination;
  if (v.renderPagination) {
    return v.renderPagination({
      pagination: v.state.pagination,
      onPaginationChange: v.actions.setPagination,
      pageSizeOptions,
    });
  }
  return (
    <DataTablePagination
      pagination={v.state.pagination}
      onPaginationChange={handlePaginationChange}
      pageSizeOptions={pageSizeOptions}
      compact
    />
  );
};

/** Chrome regions without a `disabled` API of their own dim under keepLabel (interaction is blocked by the root inert). */
const chromeBand = <TData extends DataTableData>(
  g: GridModel<TData>,
  v: ViewModel<TData>,
  content: React.ReactNode,
) => (
  <View
    width="100%"
    {...(g.disabled ? v.disabledState.chromeKnobProps : {})}>
    {content}
  </View>
);

const renderBulkBar = <TData extends DataTableData>(
  g: GridModel<TData>,
  v: ViewModel<TData>,
  placement: 'top' | 'bottom',
) =>
  g.enableRowSelection &&
  v.bulkBarPlacement === placement &&
  chromeBand(
    g,
    v,
    <DataTableBulkActions
      actions={v.resolvedBulkActions}
      maxVisibleActions={5}
      showSelectionCount
      placement={placement}
    />,
  );

// ---- Rows view ----

const renderCardsView = <TData extends DataTableData>(g: GridModel<TData>, v: ViewModel<TData>) => {
  const handleDeleteRow = v.onDeleteRow;
  const handleToggleSelectAll = g.toggleSelectAll;
  return (
    <>
      {/* Header affordances (sort / per-column filter) live in the
        grid headers; the card list restores them here. */}
      {!v.defaultCardToolbar && (
        <DataTableCardControls
          table={g.table}
          enableSorting={v.enableSorting}
          enableFiltering={g.enableFiltering}
          availableColumns={v.cardFilterColumns}
          compact={g.isCompact}
          disabled={g.disabled}
        />
      )}
      <DataTableMobileCards
        tableRows={g.displayRows}
        enableRowSelection={g.enableRowSelection}
        showRowNumbers={g.showRowNumbers}
        showDeleteRow={g.showDeleteRow}
        readOnly={g.readOnly}
        disabled={g.disabled}
        dataLength={v.tableData.length}
        minRows={g.minRows}
        hasActiveFilters={g.hasActiveFilters}
        renderCellContent={g.renderCellContent}
        onDeleteRow={handleDeleteRow}
        selectAllChecked={g.selectAllChecked}
        selectAllIndeterminate={g.selectAllIndeterminate}
        onToggleSelectAll={handleToggleSelectAll}
        compact={g.isCompact}
        selectRowLabel={g.deriveSelectRowLabel}
        queryInFlight={g.isRefetching}
        {...(g.rowPressActive ? { getRowPressProps: g.getRowPressProps } : {})}
      />
    </>
  );
};

const renderDocumentList = <TData extends DataTableData>(g: GridModel<TData>) => (
  <DataTableDocumentList
    tableRows={g.displayRows}
    enableRowSelection={g.enableRowSelection}
    disabled={g.disabled}
    hasActiveFilters={g.hasActiveFilters}
    renderCellContent={g.renderCellContent}
    compact={g.isCompact}
    selectRowLabel={g.deriveSelectRowLabel}
    queryInFlight={g.isRefetching}
    {...(g.rowPressActive ? { getRowPressProps: g.getRowPressProps } : {})}
  />
);

const isSSR = () => typeof window === 'undefined';

const renderGridView = <TData extends DataTableData>(g: GridModel<TData>, v: ViewModel<TData>) => {
  const keyboardOn = g.enableKeyboardNavigation && !isSSR();
  const radius = g.hasToolbar ? 0 : g.knobProps.borderRadiusNested.borderRadius;
  return (
    <View
      ref={(node: TamaguiElement | null) => {
        // On web the content View's host is a div.
        const el = node instanceof HTMLDivElement ? node : null;
        if (keyboardOn) {
          g.keyboardNav.containerRef.current = el;
        }
        v.scrollContainerRef.current = el;
      }}
      flexDirection="column"
      width="100%"
      // Grow 0 / shrink 1 / basis auto: the grid frame hugs its
      // rows and only compresses (into internal scroll) when the
      // parent is shorter. flexGrow 1 stretched the frame to fill
      // tall parents, painting a dead zone between the last row
      // and the frame's bottom border on short pages (the frame
      // claimed data area that held no data — Axiom 6/LC-37).
      flexGrow={0}
      flexShrink={1}
      flexBasis="auto"
      minHeight={0}
      // This View (the drag-scroll ref) is the horizontal scroll
      // container; the table inside floors at max-content so it
      // overflows here instead of panning the whole page. With
      // pinning it is the ONE scrollport sticky cells track.
      {...(g.hScroll ? { overflowX: 'auto' as const } : {})}
      aria-label={withInterp(g.t('{{label}} content', { label: g.resolvedAriaLabel }), {
        label: g.resolvedAriaLabel,
      })}
      tabIndex={keyboardOn ? 0 : undefined}
      {...{ 'data-table-grid': 'true' }}
      onKeyDown={keyboardOn ? v.handleGridKeyDown : undefined}
      onPress={keyboardOn ? g.keyboardNav.handleContainerClick : undefined}
      onBlur={keyboardOn ? g.keyboardNav.handleContainerBlur : undefined}>
      <Table
        displayMode={g.displayMode}
        alignCells={{ x: 'start', y: 'center' }}
        alignHeaderCells={{ x: 'start', y: 'center' }}
        cellHeight={g.cellHeight}
        borderTopLeftRadius={radius}
        borderTopRightRadius={radius}
        borderBottomLeftRadius={g.knobProps.borderRadiusNested.borderRadius}
        borderBottomRightRadius={g.knobProps.borderRadiusNested.borderRadius}
        marginBottom={0}
        aria-label={g.resolvedAriaLabel}
        aria-rowcount={g.totalPages * g.pageSize}
        aria-colcount={g.fullColSpan}
        width="100%"
        {...(g.hScroll ? { style: { minWidth: 'max-content' } } : {})}
        // Pinning: the Table must NOT be a scroll container (its
        // overflow:hidden base makes it one) or sticky cells stick
        // to it instead of the scrolling content View. Content
        // fits the max-content box, so nothing needs the clip.
        {...(g.hScroll && g.enableColumnPinning ? { overflow: 'visible' as const } : {})}
        // Roving-focus DOM scope for onRowPress arrow keys (LC-49).
        {...(g.rowPressActive ? { 'data-row-press-scope': 'true' } : {})}>
        {renderTableHead(g)}
        {renderTableBody(g)}
        {g.hasFooter && renderTableFoot(g)}
      </Table>
    </View>
  );
};

const renderRowsView = <TData extends DataTableData>(g: GridModel<TData>, v: ViewModel<TData>) => {
  if (v.showList) {
    return renderDocumentList(g);
  }
  return v.showCards ? renderCardsView(g, v) : renderGridView(g, v);
};

// ---- Footer chrome ----

const renderInfiniteTail = <TData extends DataTableData>(g: GridModel<TData>, v: ViewModel<TData>) => {
  const { infinite } = v;
  if (!infinite) {
    return null;
  }
  return (
    <DataTableInfiniteTail
      infinite={infinite}
      visibleCount={g.tableRowCount}
      showAppendSkeleton={!g.isVirtualized}
      rowHeightPx={g.rowHeightPx}
      fontSize={g.knobProps.sizeToken}
      gapProps={g.knobProps.gap}
      sentinel={
        !g.isVirtualized && !infinite.exhausted && isWeb ? (
          <View
            ref={g.sentinelRef}
            height={1}
            width="100%"
            aria-hidden
            {...{ 'data-testid': 'infinite-sentinel' }}
          />
        ) : null
      }
    />
  );
};

const renderAddRowButton = <TData extends DataTableData>(g: GridModel<TData>, v: ViewModel<TData>) => {
  const handleAddRow = v.onAddRow;
  return (
    <View>
      <Button
        icon={PlusIcon}
        disabled={g.disabled || (v.maxRows !== undefined && v.tableData.length >= v.maxRows)}
        onPress={handleAddRow}
        aria-label={g.t('Add Row')}>
        {g.t('Add Row')}
      </Button>
    </View>
  );
};

/**
 * DF-12 / Axiom 6: visible range/total — the footer states how many rows
 * exist even when a height-constrained body clips some below the fold
 * ("1–6 of 6", not "what you see is all").
 */
const renderRangeSummary = <TData extends DataTableData>(g: GridModel<TData>, v: ViewModel<TData>) => {
  const { pagination } = v.state;
  const total = pagination.totalCount ?? 0;
  const start = total === 0 ? 0 : pagination.pageIndex * pagination.pageSize + 1;
  const end = Math.min((pagination.pageIndex + 1) * pagination.pageSize, total);
  return (
    <Text
      fontSize={g.knobProps.sizeToken}
      color="$color11"
      aria-live="polite"
      {...{ 'data-table-range': 'true' }}>
      {/* Bidi-isolated: an RTL paragraph would otherwise reorder
          the latin/numeric runs ("1–5 of 5" → "of 5 5–1"). */}
      {bidiIsolate(withInterp(g.t('{{start}}–{{end}} of {{total}}', { start, end, total }), { start, end, total }))}
    </Text>
  );
};

/** Pagination footer (pages mode only; infinite replaces it with the tail status). */
const renderPaginationFooter = <TData extends DataTableData>(g: GridModel<TData>, v: ViewModel<TData>) => (
  <View
    paddingTop="$3"
    flexDirection="row"
    alignItems="center"
    justifyContent="space-between"
    flexWrap="wrap"
    {...g.knobProps.gap}
    {...(g.disabled ? v.disabledState.chromeKnobProps : {})}>
    {renderPaginationComponent(v)}
    {renderRangeSummary(g, v)}
  </View>
);

// ---- Root ----

/** The assembly's host props: layout, live-region semantics, and the inert `disabled` contract. */
const disabledHostProps = <TData extends DataTableData>(v: ViewModel<TData>) => ({
  ...v.disabledState.assemblyKnobProps,
  cursor: CURSOR_NOT_ALLOWED,
  ...(isWeb ? { inert: true } : { pointerEvents: 'none' as const }),
});

const hostBaseProps = <TData extends DataTableData>(g: GridModel<TData>, v: ViewModel<TData>) => ({
  flexDirection: 'column' as const,
  gap: 0,
  width: '100%' as const,
  // flexBasis auto (not flex={1} basis-0): in an auto-height parent
  // a basis-0 chain resolves to 0 and the whole table collapses to
  // a sliver; basis auto sizes to content there while still filling
  // sized parents (grow 1) and allowing inner scroll (shrink 1 +
  // minHeight 0).
  flexGrow: 1,
  flexShrink: 1,
  flexBasis: 'auto' as const,
  minHeight: 0,
  'aria-label': g.resolvedAriaLabel,
  'aria-describedby': v.ariaDescribedBy,
  'aria-live': 'polite' as const,
  'aria-atomic': 'false' as const,
  'aria-busy': g.isRefetching || undefined,
  // UX-011 / Axiom 6 HONEST STATE: the advertised `disabled` prop
  // makes the whole assembly inert and says so. `inert` (React 19)
  // blocks pointer, keyboard, and AT for every control inside —
  // including chrome (toolbar/pagination) that has no disabled API
  // of its own. LC-40 assembly fragment carries the dimWhole
  // visual; keepLabel washes per-control chrome instead (cells,
  // checkboxes, buttons receive their own `disabled` below).
  'aria-disabled': g.disabled || undefined,
});

const hostViewProps = <TData extends DataTableData>(g: GridModel<TData>, v: ViewModel<TData>) =>
  Object.assign(
    hostBaseProps(g, v),
    isWeb && v.className !== undefined && v.className !== '' ? { className: v.className } : null,
    g.disabled ? disabledHostProps(v) : null,
    v.hostProps,
  );

/** Error wins over empty chrome; the initial load uses a table-shaped skeleton (W9 / DG-ST-01,02,04 / DG-TBL-06). */
const renderAsyncState = <TData extends DataTableData>(g: GridModel<TData>, v: ViewModel<TData>) => {
  const { state, infinite } = v;
  const handleRetry = v.onRetry;
  if (state.error !== undefined && state.error !== '') {
    return (
      <AsyncBoundary
        error={state.error}
        onRetry={handleRetry}
        layout="table"
        errorTitle={g.t("Couldn't load table")}
        compact
        aria-label={g.resolvedAriaLabel}
      />
    );
  }
  // A refetch (isFetching / placeholderData) MUST keep the body mounted —
  // skeleton only when there are no rows to hold (first load).
  const isInitialLoad = state.isLoading === true || infinite?.isInitialLoading === true;
  const isRefetchingState = state.isFetching === true || state.isPlaceholderData === true;
  if (isInitialLoad && g.displayRows.length === 0 && !isRefetchingState) {
    return (
      <AsyncBoundary
        loading
        layout="table"
        aria-label={g.resolvedAriaLabel}
      />
    );
  }
  return null;
};

export const renderDataTableView = <TData extends DataTableData>(g: GridModel<TData>, v: ViewModel<TData>) => {
  const asyncState = renderAsyncState(g, v);
  if (asyncState) {
    return asyncState;
  }

  return (
    <DataTableContext.Provider
      size={v.resolvedSize}
      compact={g.isCompact}>
      <DataTableStateContext.Provider value={v.stateContextValue}>
        <View {...hostViewProps(g, v)}>
          {/* Toolbar. The width-100% wrapper is the LC-40 carrier for
              chrome that has no `disabled` API of its own: under keepLabel
              the chrome fragment dims the region (interaction is already
              blocked by the root inert). */}
          {g.hasToolbar && chromeBand(g, v, renderToolbarComponent(g, v))}

          {/* Active filter chips — visibility surface for ALL filters,
              including hidden-column filters (Axiom 6 HONEST STATE) */}
          {g.enableFiltering && chromeBand(g, v, <DataTableFilterChips />)}

          {/* Auto selection toolbar (DG-TBL-02) — placement from house bulkBarPlacement */}
          {renderBulkBar(g, v, 'top')}

          {/* Compound sub-components (children) */}
          {v.children}

          {renderRowsView(g, v)}
          {renderInfiniteTail(g, v)}
          {renderBulkBar(g, v, 'bottom')}
          {v.showAddRow && !g.readOnly && renderAddRowButton(g, v)}
          {v.enablePagination && !v.infinite && renderPaginationFooter(g, v)}
        </View>
      </DataTableStateContext.Provider>
    </DataTableContext.Provider>
  );
};
