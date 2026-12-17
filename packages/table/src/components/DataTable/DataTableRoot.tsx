/**
 * DataTableRoot - core table rendering component.
 *
 * Renders the table structure: headers, body rows, cells, footer.
 * Handles form mode vs standalone mode, toolbar, pagination, mobile
 * cards, virtualization, and keyboard navigation.
 *
 * This component calls useDataTable internally and provides state
 * via both DataTableContext (styled) and DataTableStateContext (regular).
 *
 * The root only assembles state: the bundles live in `use-root-model`, their
 * behavior in `use-root-state`, the grid builders in `grid-header` /
 * `grid-body` / `grid-row-cells`, and the rendered tree in `grid-view`.
 */

import type { Row } from '@tanstack/react-table';
import React, { useMemo, useState } from 'react';

import type { DataTableData, DataTableProps } from '../../types';

import type { DataTableFilterUi, DataTableStateContextValue, FilterEditTarget } from './data-table-state-context';
import { renderFormModeField } from './form-mode';
import type { GridModel } from './grid-model';
import { renderRowCells } from './grid-row-cells';
import { renderDataTableView } from './grid-view';
import type { ViewModel } from './grid-view';
import { omitTableOnlyProps } from './use-data-table-root';
import { useRootInteraction, useRootLayout, useRootRows } from './use-root-model';
import type { RootInteraction, RootLayout, RootRows } from './use-root-model';

export interface DataTableRootProps<TData extends DataTableData = DataTableData> extends DataTableProps<TData> {
  /** Compound sub-components rendered as children */
  children?: React.ReactNode;
  /** Structural modifier: compact layout */
  compact?: boolean;
  /** Structural modifier: disabled state */
  disabled?: boolean;
  /** Structural intent — joins the resolver path (audit 16). */
  accent?: boolean;
  error?: boolean;
  warning?: boolean;
  success?: boolean;
}

/** Props the root consumes itself; everything else is forwarded to the host element. */
const ROOT_CONSUMED_KEYS = [
  'data',
  'columns',
  'onRetry',
  'enableFiltering',
  'enableSorting',
  'enablePagination',
  'pageSizeOptions',
  'enableColumnOrdering',
  'enableColumnResizing',
  'enableGlobalSearch',
  'enableViews',
  'columnLayout',
  'layout',
  'enableVirtualization',
  'virtualizationHeight',
  'virtualizationOverscan',
  'enableRowExpansion',
  'renderSubComponent',
  'enableColumnPinning',
  'maxPinnedColumns',
  'enableGrouping',
  'enableKeyboardNavigation',
  'onRowPress',
  'rowLabel',
  'enableRowSelection',
  'selectAllScope',
  'bulkActions',
  'readOnly',
  'onCellChange',
  'name',
  'form',
  'showRowNumbers',
  'showAddRow',
  'showDeleteRow',
  'minRows',
  'maxRows',
  'defaultRow',
  'onDataChange',
  'renderToolbar',
  'renderPagination',
  'renderFilters',
  'className',
  'size',
  'compact',
  'disabled',
  'accent',
  'error',
  'warning',
  'success',
  'children',
  'aria-label',
  'aria-describedby',
] as const;

/** Chip press → toolbar filter editor channel (DataTableFilterButton consumes). */
const useFilterUi = () => {
  const [editTarget, setEditTarget] = useState<FilterEditTarget | null>(null);
  return useMemo<DataTableFilterUi>(() => ({ editTarget, requestEdit: setEditTarget }), [editTarget]);
};

interface Bundles<TData extends DataTableData> {
  layout: RootLayout<TData>;
  rows: RootRows<TData>;
  interaction: RootInteraction<TData>;
}

/** The grid builders' shared model, from the three state bundles and the root's props. */
const assembleGridModel = <TData extends DataTableData>(
  rootProps: DataTableRootProps<TData>,
  { layout, rows, interaction }: Bundles<TData>,
  hasToolbar: boolean,
): GridModel<TData> => {
  const {
    data,
    minRows = 0,
    readOnly = false,
    disabled = false,
    enableFiltering = true,
    enableRowSelection = false,
    enableRowExpansion = false,
    enableColumnPinning = false,
    enableColumnResizing = false,
    enableGrouping = false,
    enableKeyboardNavigation = false,
    showRowNumbers = false,
    showDeleteRow = false,
    renderSubComponent,
    virtualizationHeight,
    'aria-label': ariaLabel,
  } = rootProps;
  const { virtual } = rows;
  const model: GridModel<TData> = {
    t: layout.t,
    resolvedAriaLabel: ariaLabel ?? layout.t('Data table'),
    table: rows.table,
    headerGroups: rows.headerGroups,
    footerGroups: rows.footerGroups,
    hasFooter: rows.hasFooter,
    displayRows: rows.displayRows,
    tableRowCount: rows.tableRows.length,
    dataLength: data.length,
    hasActiveFilters: rows.computed.hasActiveFilters,
    totalPages: rows.computed.totalPages,
    pageSize: rows.state.pagination.pageSize,
    rowCounter: rows.rowCounter,
    rowLocationFor: rows.rowLocationFor,
    enableRowSelection,
    enableRowExpansion,
    enableFiltering,
    enableColumnPinning,
    enableColumnResizing,
    enableGrouping,
    enableKeyboardNavigation,
    showRowNumbers,
    showDeleteRow,
    readOnly,
    disabled,
    renderSubComponent,
    chrome: layout.chrome,
    knobProps: layout.knobProps,
    cellHeight: layout.cellHeight,
    selectionColWidth: layout.selectionColWidth,
    isCompact: layout.isCompact,
    hasToolbar,
    extraColumnsBefore: rows.extraColumnsBefore,
    extraColumnsAfter: rows.extraColumnsAfter,
    fullColSpan: rows.fullColSpan,
    selectAllScope: layout.selectAllScope,
    selectAllChecked: rows.selectAllChecked,
    selectAllIndeterminate: rows.selectAllIndeterminate,
    toggleSelectAll: rows.toggleSelectAll,
    isFlexLayout: layout.isFlexLayout,
    displayMode: layout.displayMode,
    hScroll: layout.hScroll,
    // In the horizontal-overflow modes, body cell content is clipped to the
    // cell box: flex-mode cells default to overflow:visible, so overlong text
    // paints over neighbor cells and bleeds out from under sticky pinned
    // columns (LC-10 containment at the cell grain).
    clipBodyCells: layout.hScroll,
    cellFlexProps: interaction.cellFlexProps,
    getColSizeProps: interaction.getColSizeProps,
    getStickyStyle: interaction.getStickyStyle,
    dnd: rows.dnd,
    pinning: interaction.pinning,
    keyboardNav: interaction.keyboardNav,
    focusedColIndex: interaction.focusedColIndex,
    excelCellNav: interaction.excelCellNav,
    rowPressActive: interaction.rowPressActive,
    getRowPressProps: interaction.getRowPressProps,
    deriveSelectRowLabel: interaction.deriveSelectRowLabel,
    renderCellContent: interaction.renderCellContent,
    renderRowContent: (row: Row<TData>, rowIndex: number, _isLastRow: boolean, cellElement?: 'div') =>
      renderRowCells(model, row, rowIndex, cellElement),
    handleDeleteRow: interaction.handleDeleteRow,
    minRows,
    ExpandCaretIcon: layout.ExpandCaretIcon,
    expandedCaretRotation: layout.expandedCaretRotation,
    isVirtualized: virtual.isVirtualized,
    virtualItems: virtual.virtualItems,
    totalSize: virtual.totalSize,
    bodyScrollRef: virtual.bodyScrollRef,
    virtualizationHeight,
    hasInfiniteTail: virtual.hasInfiniteTail,
    rowHeightPx: layout.rowHeightPx,
    tableZebraOn: layout.tableZebraOn,
    tableBodyRef: interaction.tableBodyRef,
    bodyClipped: interaction.bodyClipped,
    isRefetching: rows.queryInFlight,
    sentinelRef: virtual.sentinelRef,
  };
  return model;
};

/** The view model: host props, toolbar/pagination wiring, and the row handlers of the current mode. */
const assembleViewModel = <TData extends DataTableData>(
  rootProps: DataTableRootProps<TData>,
  { layout, rows, interaction }: Bundles<TData>,
  extras: {
    stateContextValue: DataTableStateContextValue<TData>;
    hasCardSort: boolean;
    defaultCardToolbar: boolean;
    tableData: TData[];
    onAddRow: () => void;
    onDeleteRow: (rowIndex: number) => void;
  },
): ViewModel<TData> => {
  const {
    className,
    children,
    onRetry,
    enableViews = false,
    enableGlobalSearch = true,
    enableSorting = true,
    enablePagination = true,
    renderToolbar,
    renderPagination,
    pageSizeOptions,
    bulkActions,
    maxRows,
    showAddRow = false,
    'aria-describedby': ariaDescribedBy,
  } = rootProps;
  return {
    hostProps: omitTableOnlyProps(rootProps, ROOT_CONSUMED_KEYS),
    className,
    ariaDescribedBy,
    children,
    disabledState: layout.disabledState,
    resolvedSize: layout.resolvedSize,
    stateContextValue: extras.stateContextValue,
    state: rows.state,
    actions: rows.actions,
    infinite: rows.infinite,
    onRetry,
    enableViews,
    enableGlobalSearch,
    enableSorting,
    enablePagination,
    renderToolbar,
    renderPagination,
    pageSizeOptions,
    defaultCardToolbar: extras.defaultCardToolbar,
    hasCardSort: extras.hasCardSort,
    cardFilterColumns: rows.cardFilterColumns,
    showList: layout.showList,
    showCards: layout.showCards,
    bulkBarPlacement: layout.bulkBarPlacement,
    resolvedBulkActions: bulkActions ?? [],
    scrollContainerRef: interaction.scrollContainerRef,
    handleGridKeyDown: interaction.handleGridKeyDown,
    tableData: extras.tableData,
    maxRows,
    showAddRow,
    onAddRow: extras.onAddRow,
    onDeleteRow: extras.onDeleteRow,
  };
};

export const DataTableRoot = <TData extends DataTableData = DataTableData>(rootProps: DataTableRootProps<TData>) => {
  const layout = useRootLayout(rootProps);
  const rows = useRootRows(rootProps, layout);
  const interaction = useRootInteraction(rootProps, layout, rows);
  const filterUi = useFilterUi();
  const { table, state, actions, computed } = rows;
  const { selectAllScope } = layout;
  const stateContextValue = useMemo<DataTableStateContextValue<TData>>(
    () => ({ table, state, actions, computed, selectAllScope, filterUi }),
    [table, state, actions, computed, selectAllScope, filterUi],
  );

  const { showCards } = layout;
  const { enableSorting = true, enableGlobalSearch = true, enableFiltering = true, enableViews = false } = rootProps;
  const hasCardSort = showCards && enableSorting && table.getVisibleLeafColumns().some((column) => column.getCanSort());
  const defaultCardToolbar = showCards && !rootProps.renderToolbar;
  const cardToolbarShown = defaultCardToolbar && hasCardSort;
  const hasToolbar = enableGlobalSearch || enableFiltering || enableViews || cardToolbarShown;

  const bundles = { layout, rows, interaction };
  const renderInner = (tableData: TData[], onAddRow: () => void, onDeleteRow: (rowIndex: number) => void) =>
    renderDataTableView(
      assembleGridModel(rootProps, bundles, hasToolbar),
      assembleViewModel(rootProps, bundles, {
        stateContextValue,
        hasCardSort,
        defaultCardToolbar,
        tableData,
        onAddRow,
        onDeleteRow,
      }),
    );

  const { name, readOnly = false, disabled = false, minRows = 0, maxRows, defaultRow } = rootProps;
  if (interaction.isFormMode && name !== undefined) {
    return renderFormModeField({
      form: interaction.resolvedForm,
      name,
      readOnly,
      disabled,
      minRows,
      maxRows,
      defaultRow,
      render: renderInner,
    });
  }

  return renderInner(rootProps.data, interaction.handleAddRow, interaction.handleDeleteRow);
};
