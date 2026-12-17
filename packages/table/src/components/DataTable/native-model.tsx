/**
 * The state behind the native DataTable root, as one model the native
 * builders read: layout (chrome, sizing), rows (table state, display rows,
 * selection, virtualization flags), and editing/press (form mode, row
 * actions, cell content, row press). The root only assembles it.
 */

import { useFormField } from '@repo/forms';
import type { FlashListRef } from '@shopify/flash-list';
import type { Cell, Row } from '@tanstack/react-table';
import React, { useCallback, useMemo, useRef } from 'react';

import type { DataTableData } from '../../types';
import { DataTableCell } from '../DataTableCell';
import { DataTableColumnPinning } from '../DataTableColumnPinning';

import { CellContent } from './CellContent';
import type { DataTableStateContextValue } from './data-table-state-context';
import type { DataTableRootProps } from './DataTableRoot';
import { asDataTableColumn, headerText, resolveSizeFromToken } from './root-helpers';
import { useDataTableRootChrome, useDataTableRootTable, useDisplayRows, useExpandCaret } from './use-data-table-root';
import { useDataTableRowActions } from './use-data-table-row-actions';
import { useRowLabels, useSelectAll } from './use-root-state';

const CELL_HEIGHT_BY_SIZE = { sm: '$6', md: '$8', lg: '$10' } as const;

/** Props the native root consumes itself; everything else is forwarded to the host element. */
export const NATIVE_CONSUMED_KEYS = [
  'data',
  'columns',
  'onRetry',
  'enableFiltering',
  'enablePagination',
  'pageSizeOptions',
  'enableColumnResizing',
  'enableGlobalSearch',
  'enableViews',
  'layout',
  'enableVirtualization',
  'virtualizationHeight',
  'virtualizationOverscan',
  'enableRowExpansion',
  'renderSubComponent',
  'enableRowSelection',
  'selectAllScope',
  'bulkActions',
  'enableColumnPinning',
  'maxPinnedColumns',
  'enableKeyboardNavigation',
  'onRowPress',
  'rowLabel',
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
  // Table-state options the native root never reads itself (useDataTableRootTable consumes them from the props).
  'enableSorting',
  'enableColumnOrdering',
  'columnLayout',
  'enableGrouping',
] as const;

/** The root's feature flags with their defaults applied. */
const nativeFlags = <TData extends DataTableData>(rootProps: DataTableRootProps<TData>) => {
  const {
    data,
    enableRowSelection = false,
    enableRowExpansion = false,
    showRowNumbers = false,
    showDeleteRow = false,
    readOnly = false,
    disabled = false,
    minRows = 0,
    maxRows,
    renderSubComponent,
    virtualizationHeight,
    virtualizationOverscan = 5,
  } = rootProps;
  return {
    data,
    enableRowSelection,
    enableRowExpansion,
    showRowNumbers,
    showDeleteRow,
    readOnly,
    disabled,
    minRows,
    maxRows,
    renderSubComponent,
    virtualizationHeight,
    virtualizationOverscan,
  };
};

const useNativeLayout = <TData extends DataTableData>(rootProps: DataTableRootProps<TData>) => {
  const { layout = 'auto', compact = false, accent, error, warning, success, size, selectAllScope } = rootProps;
  const chromeState = useDataTableRootChrome({ layout, compact, accent, error, warning, success });
  const { knobProps, chrome } = chromeState;
  const resolvedSize = size ?? resolveSizeFromToken(knobProps.sizeToken);
  return {
    ...chromeState,
    ...useExpandCaret(),
    resolvedSize,
    cellHeight: CELL_HEIGHT_BY_SIZE[resolvedSize],
    isCompact: resolvedSize === 'sm' || compact,
    bulkBarPlacement: knobProps.bulkBarPlacement === 'bottom' ? ('bottom' as const) : ('top' as const),
    // House selectAllScope knob (DG-TBL-03): prop overrides knob; default page.
    selectAllScope:
      selectAllScope ?? (knobProps.selectAllScope === 'filtered' ? ('filtered' as const) : ('page' as const)),
    rowHeightPx: chrome.rowPx,
    tableZebraOn: knobProps.tableZebra === 'on',
  };
};

type NativeLayout<TData extends DataTableData> = ReturnType<typeof useNativeLayout<TData>>;

interface SizedColumn {
  getSize: () => number;
  columnDef: { size?: number; minSize?: number; maxSize?: number };
}

/** Width/flex props of a column's cell: resizable → live size, declared size → fixed, else the last cell fills. */
const nativeColSizeProps = (resizable: boolean, col: SizedColumn, isLastCell: boolean) => {
  const { size, minSize, maxSize } = col.columnDef;
  if (resizable) {
    return { width: col.getSize(), minWidth: minSize ?? 0, maxWidth: maxSize ?? Number.MAX_SAFE_INTEGER, flex: 0 };
  }
  if (size != null) {
    return { width: size, minWidth: minSize ?? size, flex: 0 };
  }
  const fill = isLastCell ? 1 : 0;
  return { flex: fill, flexShrink: fill, flexGrow: fill };
};

const useNativeRows = <TData extends DataTableData>(
  rootProps: DataTableRootProps<TData>,
  layout: NativeLayout<TData>,
) => {
  const {
    enableRowSelection = false,
    enableRowExpansion = false,
    enableColumnResizing = false,
    enableColumnPinning = false,
    maxPinnedColumns = 3,
    enableVirtualization = false,
    virtualizationHeight,
    showRowNumbers = false,
    showDeleteRow = false,
    readOnly = false,
    disabled = false,
  } = rootProps;
  const { table, state, actions, computed } = useDataTableRootTable(rootProps, { enableKeyboardNavigation: false });
  const { infinite } = computed;
  const selectAll = useSelectAll(table, enableRowSelection, layout.selectAllScope);
  const { headerGroups, tableRows, displayRows, queryInFlight } = useDisplayRows({ table, state, infinite });
  const flashListRef = useRef<FlashListRef<Row<TData>>>(null);
  const getColSizeProps = useCallback(
    (col: SizedColumn, isLastCell = false) => nativeColSizeProps(enableColumnResizing, col, isLastCell),
    [enableColumnResizing],
  );
  const isVirtualized = enableVirtualization && (virtualizationHeight ?? 0) > 0;

  // DataTableColumnPinning is a hook-style helper (it calls useState/useMemo/
  // useCallback internally), so it must run unconditionally at the top level —
  // the previous useMemo wrapper made its hooks conditional (crash class the
  // web variant already fixed).
  // oxlint-disable-next-line react/capitalized-calls -- hook-style helper (see above), not a component
  const pinningHelpers = DataTableColumnPinning({ table, maxPinnedColumns, allowPinning: true, disabled });

  return {
    table,
    state,
    actions,
    computed,
    infinite,
    ...selectAll,
    headerGroups,
    tableRows,
    displayRows,
    queryInFlight,
    footerGroups: table.getFooterGroups(),
    flashListRef,
    getColSizeProps,
    isVirtualized,
    // Only the grid virtualizes on native; list and cards render in flow.
    isVirtualGrid: isVirtualized && !layout.showList && !layout.showCards,
    pinning: enableColumnPinning ? pinningHelpers : null,
    extraColumnsBefore: Number(showRowNumbers) + Number(enableRowExpansion),
    extraColumnsAfter: showDeleteRow && !readOnly ? 1 : 0,
  };
};

// ---- Cell content ----

interface CellOptions {
  readOnly: boolean;
  disabled: boolean;
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a cell value is whatever the column's field editor emits; it is forwarded untouched to the consumer
  onCellChange: (rowIndex: number, columnId: string, value: unknown) => void;
}

const renderFieldCell = <TData extends DataTableData>(
  cell: Cell<TData, unknown>,
  rowIndex: number,
  rowData: TData,
  { readOnly, disabled, onCellChange }: CellOptions,
) => {
  const columnDef = asDataTableColumn(cell.column.columnDef);
  const columnId = cell.column.id;
  return (
    <DataTableCell
      value={cell.getValue()}
      field={columnDef.field}
      fieldProps={columnDef.fieldProps}
      // oxlint-disable-next-line anti-slop/no-unknown-parameters -- DataTableCell emits arbitrary consumer values
      onChange={(newValue: unknown) => {
        onCellChange(rowIndex, columnId, newValue);
      }}
      readOnly={readOnly}
      disabled={disabled}
      columnId={columnId}
      columnLabel={headerText(columnDef.header)}
      rowIndex={rowIndex}
      rowData={rowData}
    />
  );
};

const useNativeEditing = <TData extends DataTableData>(
  rootProps: DataTableRootProps<TData>,
  layout: NativeLayout<TData>,
) => {
  const {
    data,
    readOnly = false,
    disabled = false,
    onCellChange,
    onDataChange,
    defaultRow,
    minRows = 0,
    maxRows,
    name,
    form: formProp,
  } = rootProps;
  const { resolvedForm } = useFormField({ form: formProp });
  const isFormMode = name !== undefined && name !== '' && resolvedForm !== undefined;
  const { handleCellChange, handleAddRow, handleDeleteRow } = useDataTableRowActions({
    data,
    onCellChange,
    onDataChange,
    defaultRow,
    readOnly,
    disabled,
    isFormMode,
    minRows,
    maxRows,
  });
  const { knobProps } = layout;
  const renderCellContent = useCallback(
    (cell: Cell<TData, unknown>, rowIndex: number, rowData: TData) => {
      const { cell: cellDef, field } = asDataTableColumn(cell.column.columnDef);
      if (cellDef !== undefined && cellDef !== '' && field === undefined) {
        return (
          <CellContent
            cellDef={cellDef}
            ctx={cell.getContext()}
            fontSize={knobProps.label.fontSize}
          />
        );
      }
      return renderFieldCell(cell, rowIndex, rowData, {
        readOnly,
        disabled,
        onCellChange: (index, columnId, value) => {
          void handleCellChange(index, columnId, value);
        },
      });
    },
    [handleCellChange, readOnly, disabled, knobProps.label.fontSize],
  );
  return { resolvedForm, isFormMode, handleAddRow, handleDeleteRow, renderCellContent };
};

// ---- Row press (onRowPress): the ROW is one pressable unit ----
// Native twin of the web contract: press anywhere on the row activates.
// Inner controls need no isolation walk here — native nested pressables
// claim the gesture responder, so a child press never bubbles to the row
// (see utils/row-press.ts). Roving tabindex is a web-only concern.
const useNativeRowPress = <TData extends DataTableData>(
  rootProps: DataTableRootProps<TData>,
  layout: NativeLayout<TData>,
) => {
  const { onRowPress, rowLabel, disabled = false } = rootProps;
  const rowPressActive = Boolean(onRowPress) && !disabled;
  const { deriveRowLabel, deriveSelectRowLabel } = useRowLabels(rowLabel, layout.t);

  const getRowPressProps = useCallback(
    // The card list asks for the "card" variant. Native carries no DOM row
    // role for it to override, so both variants land on role="button".
    (row: Row<TData>, index: number, _variant: 'row' | 'card' = 'row') => {
      if (!rowPressActive) {
        return {};
      }
      return {
        onPress: () => onRowPress?.(row.original, index),
        role: 'button' as const,
        'aria-label': deriveRowLabel(row, index),
      };
    },
    [rowPressActive, onRowPress, deriveRowLabel],
  );
  return { rowPressActive, getRowPressProps, deriveSelectRowLabel };
};

/** Everything the native builders read, assembled once per render. */
export const useNativeModel = <TData extends DataTableData>(rootProps: DataTableRootProps<TData>) => {
  const layout = useNativeLayout(rootProps);
  const rows = useNativeRows(rootProps, layout);
  const { table, state, actions, computed } = rows;
  const { selectAllScope } = layout;
  const stateContextValue = useMemo<DataTableStateContextValue<TData>>(
    () => ({ table, state, actions, computed, selectAllScope }),
    [table, state, actions, computed, selectAllScope],
  );
  return {
    stateContextValue,
    ...nativeFlags(rootProps),
    ...layout,
    ...rows,
    ...useNativeEditing(rootProps, layout),
    ...useNativeRowPress(rootProps, layout),
  };
};

export type NativeModel<TData extends DataTableData> = ReturnType<typeof useNativeModel<TData>>;
