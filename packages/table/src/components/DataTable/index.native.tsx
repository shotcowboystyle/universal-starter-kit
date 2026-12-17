/**
 * DataTable - compound component for data tables (native variant).
 *
 * Uses FlashList for virtualization on native platforms.
 * Exports the same interface as the web version.
 *
 * The root only assembles `useNativeModel`; the grid builders live in
 * `native-grid`, the state in `native-model`.
 */

import { PlusIcon } from '@phosphor-icons/react';
import { Button, Field } from '@repo/forms';
import { Table } from '@repo/table-primitives';
import { AsyncBoundary, ScrollView } from '@repo/ui';
import React from 'react';
import { View, withStaticProperties } from 'tamagui';

import type { DataTableColumnType, DataTableData, DataTableField } from '../../types';
import { DEFAULT_PAGE_SIZE_OPTIONS, INFINITE_TRIGGER_ROWS } from '../../utils/pagination-defaults';
import { DataTableBulkActions } from '../DataTableBulkActions';
import { DataTableExport } from '../DataTableExport';
import { DataTableFilters } from '../DataTableFilters';
import { DataTableGrouping } from '../DataTableGrouping';
import { DataTablePagination } from '../DataTablePagination';
import { DataTableSearch } from '../DataTableSearch';
import { DataTableToolbar } from '../DataTableToolbar';
import { DataTableViewOptions } from '../DataTableViewOptions';

import { DataTableContext } from './data-table-context';
import { DataTableStateContext } from './data-table-state-context';
import { DataTableDocumentList } from './DataTableDocumentList';
import { DataTableInfiniteTail } from './DataTableInfiniteTail';
import { DataTableMobileCards } from './DataTableMobileCards';
import type { DataTableRootProps } from './DataTableRoot';
import { appendRowHandler, removeRowHandler } from './form-row-handlers';
import { renderNativeFoot, renderNativeGridBody, renderNativeHead } from './native-grid';
import { NATIVE_CONSUMED_KEYS, useNativeModel } from './native-model';
import type { NativeModel } from './native-model';
import { NativeInfiniteSentinel } from './NativeInfiniteSentinel';
import { omitTableOnlyProps } from './use-data-table-root';

export { useDataTableState } from './data-table-state-context';
export type { DataTableRootProps } from './DataTableRoot';

type FieldFilterType = Exclude<DataTableColumnType, 'money'>;

const filterTypeByField: Partial<Record<DataTableField, FieldFilterType>> = {
  stepper: 'number',
  slider: 'number',
  progress: 'number',
  rating: 'number',
  duration: 'number',
  datepicker: 'date',
  datetimepicker: 'date',
  timepicker: 'date',
  daterangepicker: 'date',
  multidatepicker: 'date',
  checkbox: 'boolean',
  switch: 'boolean',
  select: 'select',
  combobox: 'select',
  radiogroup: 'select',
  togglegroup: 'select',
};

/** Maps field type to filter-compatible types */
const mapFieldToFilterType = (field?: DataTableField): FieldFilterType =>
  field === undefined ? 'text' : (filterTypeByField[field] ?? 'text');

const DEFAULT_TABLE_LABEL = 'Data table';

// ---- View pieces ----

interface NativeView<TData extends DataTableData> {
  rootProps: DataTableRootProps<TData>;
  /** The rows this render shows: the data prop, or the form array field's value. */
  tableData: TData[];
  onAddRow: () => void;
  onDeleteRow: (rowIndex: number) => void;
}

/** Error wins over empty; the initial load uses the table skeleton (W9 / DG-ST-01,02,04). */
const renderAsyncState = <TData extends DataTableData>(m: NativeModel<TData>, { rootProps }: NativeView<TData>) => {
  const { state, infinite, displayRows } = m;
  const label = rootProps['aria-label'] ?? DEFAULT_TABLE_LABEL;
  const handleRetry = rootProps.onRetry;
  if (state.error !== undefined && state.error !== '') {
    return (
      <AsyncBoundary
        error={state.error}
        onRetry={handleRetry}
        layout="table"
        errorTitle={m.t("Couldn't load table")}
        compact
        aria-label={label}
      />
    );
  }
  const loadingFirstPage = state.isLoading === true || infinite?.isInitialLoading === true;
  const nothingToHold = state.isFetching !== true && state.isPlaceholderData !== true;
  if (loadingFirstPage && displayRows.length === 0 && nothingToHold) {
    return (
      <AsyncBoundary
        loading
        layout="table"
        aria-label={label}
      />
    );
  }
  return null;
};

/** The default toolbar (search, filters, views), or the consumer's `renderToolbar`. */
// oxlint-disable-next-line typescript/promise-function-async -- returns a ReactNode; React 19's ReactNode union includes Promise
const renderToolbarSlot = <TData extends DataTableData>(
  m: NativeModel<TData>,
  rootProps: DataTableRootProps<TData>,
) => {
  const { state, actions } = m;
  const { setGlobalFilter: handleGlobalFilterChange, clearFilters: handleClearFilters } = actions;
  const { saveView: handleSaveView, loadView: handleLoadView } = actions;
  const { enableViews = false, enableGlobalSearch = true, enableFiltering = true } = rootProps;
  if (rootProps.renderToolbar) {
    return rootProps.renderToolbar({
      globalFilter: state.globalFilter ?? '',
      onGlobalFilterChange: actions.setGlobalFilter,
      onClearFilters: actions.clearFilters,
      onSaveView: actions.saveView,
      onLoadView: actions.loadView,
      views: state.views,
      activeViewId: state.activeViewId,
      isFetching: Boolean(state.isFetching),
    });
  }
  return (
    <DataTableToolbar
      globalFilter={state.globalFilter ?? ''}
      onGlobalFilterChange={handleGlobalFilterChange}
      onClearFilters={handleClearFilters}
      onSaveView={handleSaveView}
      onLoadView={handleLoadView}
      views={state.views}
      activeViewId={state.activeViewId}
      enableViews={enableViews}
      enableGlobalSearch={enableGlobalSearch}
      enableFiltering={enableFiltering}
      isFetching={Boolean(state.isFetching)}
    />
  );
};

/** The default pagination footer, or the consumer's `renderPagination`. */
// oxlint-disable-next-line typescript/promise-function-async -- returns a ReactNode; React 19's ReactNode union includes Promise
const renderPaginationSlot = <TData extends DataTableData>(
  m: NativeModel<TData>,
  rootProps: DataTableRootProps<TData>,
) => {
  const { state, actions } = m;
  const pageSizeOptions = rootProps.pageSizeOptions ?? [...DEFAULT_PAGE_SIZE_OPTIONS];
  const handlePaginationChange = actions.setPagination;
  if (rootProps.renderPagination) {
    return rootProps.renderPagination({
      pagination: state.pagination,
      onPaginationChange: actions.setPagination,
      pageSizeOptions,
    });
  }
  return (
    <DataTablePagination
      pagination={state.pagination}
      onPaginationChange={handlePaginationChange}
      pageSizeOptions={pageSizeOptions}
      showInfo={!m.sm}
    />
  );
};

/** A chrome slot (toolbar, bars, footer): the width-100% carrier that dims with a disabled table. */
const chromeSlot = <TData extends DataTableData>(m: NativeModel<TData>, content: React.ReactNode, key?: string) => (
  <View
    key={key}
    width="100%"
    {...(m.disabled ? m.disabledState.chromeKnobProps : {})}>
    {content}
  </View>
);

const renderBulkBar = <TData extends DataTableData>(
  m: NativeModel<TData>,
  rootProps: DataTableRootProps<TData>,
  placement: 'top' | 'bottom',
) =>
  m.enableRowSelection && m.bulkBarPlacement === placement
    ? chromeSlot(
        m,
        <DataTableBulkActions
          actions={rootProps.bulkActions ?? []}
          maxVisibleActions={5}
          showSelectionCount
          placement={placement}
        />,
      )
    : null;

const renderDocumentList = <TData extends DataTableData>(m: NativeModel<TData>) => (
  <DataTableDocumentList
    tableRows={m.displayRows}
    enableRowSelection={m.enableRowSelection}
    disabled={m.disabled}
    hasActiveFilters={m.computed.hasActiveFilters}
    renderCellContent={m.renderCellContent}
    compact={m.isCompact}
    selectRowLabel={m.deriveSelectRowLabel}
    queryInFlight={m.queryInFlight}
    {...(m.rowPressActive ? { getRowPressProps: m.getRowPressProps } : {})}
  />
);

const renderCardList = <TData extends DataTableData>(m: NativeModel<TData>, v: NativeView<TData>) => {
  const handleDeleteRow = v.onDeleteRow;
  const handleToggleSelectAll = m.toggleSelectAll;
  return (
    <View
      flexDirection="column"
      gap="$2">
      <DataTableMobileCards
        tableRows={m.displayRows}
        enableRowSelection={m.enableRowSelection}
        showRowNumbers={m.showRowNumbers}
        showDeleteRow={m.showDeleteRow}
        readOnly={m.readOnly}
        disabled={m.disabled}
        dataLength={v.tableData.length}
        minRows={m.minRows}
        hasActiveFilters={m.computed.hasActiveFilters}
        renderCellContent={m.renderCellContent}
        onDeleteRow={handleDeleteRow}
        selectAllChecked={m.selectAllChecked}
        selectAllIndeterminate={m.selectAllIndeterminate}
        onToggleSelectAll={handleToggleSelectAll}
        compact={m.isCompact}
        selectRowLabel={m.deriveSelectRowLabel}
        queryInFlight={m.queryInFlight}
        {...(m.rowPressActive ? { getRowPressProps: m.getRowPressProps } : {})}
      />
      {v.rootProps.enablePagination !== false && !m.infinite && chromeSlot(m, renderPaginationSlot(m, v.rootProps))}
    </View>
  );
};

const renderGridLayout = <TData extends DataTableData>(m: NativeModel<TData>, { rootProps }: NativeView<TData>) => {
  const label = rootProps['aria-label'] ?? DEFAULT_TABLE_LABEL;
  const { enablePagination = true } = rootProps;
  return (
    <ScrollView
      horizontal
      maxWidth="100%">
      <View
        flex={1}
        flexDirection="column"
        width="100%"
        paddingBottom={enablePagination ? '$10' : undefined}
        aria-label={`${label} content`}>
        <Table
          alignCells={{ x: 'start', y: 'center' }}
          alignHeaderCells={{ x: 'start', y: 'center' }}
          cellHeight={m.cellHeight}
          {...m.knobProps.borderRadiusNested}
          width="100%"
          aria-label={label}
          aria-rowcount={m.computed.totalPages * m.state.pagination.pageSize}
          aria-colcount={m.table.getVisibleLeafColumns().length + m.extraColumnsBefore + m.extraColumnsAfter}>
          {renderNativeHead(m)}
          <Table.Body aria-label="Table data">{renderNativeGridBody(m)}</Table.Body>
          {renderNativeFoot(m.footerGroups)}
        </Table>
      </View>
    </ScrollView>
  );
};

const renderLayoutBody = <TData extends DataTableData>(m: NativeModel<TData>, v: NativeView<TData>) => {
  if (m.showList) {
    return renderDocumentList(m);
  }
  return m.showCards ? renderCardList(m, v) : renderGridLayout(m, v);
};

/** The consumer's filter builder, fed the table's filter state and columns. */
// oxlint-disable-next-line typescript/promise-function-async -- returns a ReactNode; React 19's ReactNode union includes Promise
const renderFiltersSlot = <TData extends DataTableData>(m: NativeModel<TData>, rootProps: DataTableRootProps<TData>) =>
  rootProps.renderFilters?.({
    filters: m.state.filters ?? [],
    onFiltersChange: m.actions.setFilters,
    onAddFilter: (filter) => {
      m.actions.addFilter(filter);
    },
    onRemoveFilter: m.actions.removeFilter,
    onClearFilters: m.actions.clearFilters,
    availableColumns: rootProps.columns.map((col) => ({
      id: col.id ?? '',
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- TanStack header is a string or a render function; typeof is the discriminant
      label: typeof col.header === 'string' ? col.header : (col.id ?? ''),
      type: mapFieldToFilterType(col.field),
    })),
  });

const renderInfiniteTail = <TData extends DataTableData>(m: NativeModel<TData>) => {
  const { infinite, rowHeightPx, isVirtualGrid } = m;
  return infinite ? (
    <DataTableInfiniteTail
      infinite={infinite}
      visibleCount={m.tableRows.length}
      showAppendSkeleton={!isVirtualGrid}
      rowHeightPx={rowHeightPx}
      fontSize={m.knobProps.sizeToken}
      gapProps={m.knobProps.gap}
      sentinel={
        !isVirtualGrid && !infinite.exhausted ? (
          <NativeInfiniteSentinel
            // oxlint-disable-next-line react/jsx-handler-names -- loadMore is the infinite controller's own action name
            onVisible={infinite.loadMore}
            leadPx={INFINITE_TRIGGER_ROWS * rowHeightPx}
          />
        ) : null
      }
    />
  ) : null;
};

const renderAddRow = <TData extends DataTableData>(m: NativeModel<TData>, v: NativeView<TData>) => {
  const { maxRows, showAddRow = false } = v.rootProps;
  const handleAddRow = v.onAddRow;
  return showAddRow && !m.readOnly ? (
    <View>
      <Button
        icon={PlusIcon}
        disabled={m.disabled || (maxRows !== undefined && v.tableData.length >= maxRows)}
        onPress={handleAddRow}
        aria-label={m.t('Add Row')}>
        {m.t('Add Row')}
      </Button>
    </View>
  ) : null;
};

/** UX-011 / Axiom 6 HONEST STATE: `disabled` makes the whole assembly inert (pointerEvents none blocks every touch) and says so (aria-disabled). */
const disabledAssemblyProps = <TData extends DataTableData>(m: NativeModel<TData>) =>
  m.disabled ? { ...m.disabledState.assemblyKnobProps, pointerEvents: 'none' as const } : {};

const renderNativeView = <TData extends DataTableData>(m: NativeModel<TData>, v: NativeView<TData>) => {
  const early = renderAsyncState(m, v);
  if (early) {
    return early;
  }
  const { rootProps } = v;
  const {
    enableGlobalSearch = true,
    enableFiltering = true,
    enableViews = false,
    enablePagination = true,
    children,
  } = rootProps;
  const hasToolbar = enableGlobalSearch || enableFiltering || enableViews;
  return (
    <DataTableContext.Provider
      size={m.resolvedSize}
      compact={m.isCompact}>
      <DataTableStateContext.Provider value={m.stateContextValue}>
        <View
          flexDirection="column"
          gap="$6"
          aria-label={rootProps['aria-label'] ?? DEFAULT_TABLE_LABEL}
          aria-describedby={rootProps['aria-describedby']}
          aria-live="polite"
          aria-atomic="false"
          aria-busy={m.queryInFlight || undefined}
          {...m.knobProps.containerRadius}
          aria-disabled={m.disabled || undefined}
          {...disabledAssemblyProps(m)}
          {...omitTableOnlyProps(rootProps, NATIVE_CONSUMED_KEYS)}>
          {hasToolbar && chromeSlot(m, renderToolbarSlot(m, rootProps))}
          {renderBulkBar(m, rootProps, 'top')}
          {children}
          {renderFiltersSlot(m, rootProps)}
          {renderLayoutBody(m, v)}
          {renderInfiniteTail(m)}
          {renderBulkBar(m, rootProps, 'bottom')}
          {renderAddRow(m, v)}
          {!m.showCards && enablePagination && !m.infinite && chromeSlot(m, renderPaginationSlot(m, rootProps))}
        </View>
      </DataTableStateContext.Provider>
    </DataTableContext.Provider>
  );
};

const DataTableRoot = <TData extends DataTableData = DataTableData>(rootProps: DataTableRootProps<TData>) => {
  const m = useNativeModel(rootProps);
  const { name, data, defaultRow } = rootProps;

  if (m.isFormMode && name !== undefined) {
    return (
      <Field
        form={m.resolvedForm}
        name={name}
        mode="array">
        {(field) => {
          // SAFETY: the array field under `name` holds this table's rows
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the form API types field values as unknown
          const formData = (field.state.value as TData[] | undefined) ?? [];
          const setFormData = (next: TData[]) => {
            field.handleChange(next);
          };
          return renderNativeView(m, {
            rootProps,
            tableData: formData,
            onAddRow: appendRowHandler(formData, setFormData, defaultRow, m),
            onDeleteRow: removeRowHandler(formData, setFormData, m),
          });
        }}
      </Field>
    );
  }

  return renderNativeView(m, {
    rootProps,
    tableData: data,
    onAddRow: m.handleAddRow,
    onDeleteRow: m.handleDeleteRow,
  });
};

export const DataTable = withStaticProperties(DataTableRoot, {
  Toolbar: DataTableToolbar,
  Filters: DataTableFilters,
  Pagination: DataTablePagination,
  BulkActions: DataTableBulkActions,
  SelectionToolbar: DataTableBulkActions,
  Export: DataTableExport,
  Search: DataTableSearch,
  ViewOptions: DataTableViewOptions,
  Grouping: DataTableGrouping,
});
