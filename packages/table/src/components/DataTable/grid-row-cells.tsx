/**
 * Cell rendering of one DataTable row: the cell content renderer (custom
 * cells vs the built-in field editors) and the row's chrome + data cells.
 */

import { Checkbox } from '@repo/forms';
import { Table } from '@repo/table-primitives';
import type { Cell, Row } from '@tanstack/react-table';
import React, { useCallback } from 'react';
import { Text, View } from 'tamagui';

import type { DataTableData } from '../../types';
import { alignToFlex } from '../../utils/column-align';
import { DataTableCell } from '../DataTableCell';

import { CellContent } from './CellContent';
import { DeleteRowButton, expandToggleLabel } from './DataTableRowParts';
import type { GridKnobProps, GridModel } from './grid-model';
import {
  CURSOR_NOT_ALLOWED,
  CURSOR_POINTER,
  asDataTableColumn,
  edgeLocation,
  getColumnField,
  headerText,
  pinnedCellProps,
  resolveColumnAlign,
} from './root-helpers';
import { tableCellKeyboardProps } from './row-state-chrome';

// ---- Cell content ----

interface CellContentOptions {
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a cell value is whatever the column's field editor emits; it is forwarded untouched to the consumer
  handleCellChange: (rowIndex: number, columnId: string, value: unknown) => Promise<void>;
  readOnly: boolean;
  disabled: boolean;
  knobProps: GridKnobProps;
  isCompact: boolean;
}

/**
 * DG-TBL-01 for CUSTOM cell renderers: the cell box's own justifyContent
 * no-ops in the semantic-table displayMode (display: table-cell is not a flex
 * container), so the column's resolved alignment rides this full-width flex
 * container instead — consumers never self-align. The built-in DataTableCell
 * branch aligns internally (CellWrapper) and stays unwrapped.
 */
const renderCustomCell = <TData extends DataTableData>(
  cell: Cell<TData, unknown>,
  fontSize: GridKnobProps['label']['fontSize'],
) => {
  const columnDef = asDataTableColumn(cell.column.columnDef);
  const customAlign = resolveColumnAlign({ ...columnDef, id: cell.column.id });
  return (
    <View
      width="100%"
      minWidth={0}
      flexDirection="row"
      alignItems="center"
      justifyContent={alignToFlex(customAlign)}
      {...{ 'data-cell-align': customAlign }}>
      <CellContent
        cellDef={columnDef.cell}
        ctx={cell.getContext()}
        fontSize={fontSize}
      />
    </View>
  );
};

/** The row's value in the column a date-range field is linked to, and the setter for it. */
const linkedDateRange = (
  linkedColumn: string | undefined,
  rowData: DataTableData,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a cell value is whatever the column's field editor emits; it is forwarded untouched to the consumer
  setLinked: (columnId: string, value: unknown) => void,
) => {
  if (linkedColumn === undefined || linkedColumn === '') {
    return null;
  }
  const linkedValue: unknown = rowData[linkedColumn];
  return {
    linkedValue,
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a cell value is whatever the column's field editor emits; it is forwarded untouched to the consumer
    onLinkedChange: (newValue: unknown) => {
      setLinked(linkedColumn, newValue);
    },
  };
};

export const useRenderCellContent = <TData extends DataTableData>({
  handleCellChange,
  readOnly,
  disabled,
  knobProps,
  isCompact,
}: CellContentOptions) => {
  const { sizeToken, label } = knobProps;
  return useCallback(
    (cell: Cell<TData, unknown>, rowIndex: number, rowData: TData) => {
      const columnDef = asDataTableColumn(cell.column.columnDef);
      if (Boolean(columnDef.cell) && columnDef.field === undefined) {
        return renderCustomCell(cell, label.fontSize);
      }
      const columnId = cell.column.id;
      const linked = linkedDateRange(
        columnDef.fieldProps?.dateRangeLinkedColumn,
        rowData,
        (linkedColumnId, newValue) => {
          void handleCellChange(rowIndex, linkedColumnId, newValue);
        },
      );

      return (
        <DataTableCell
          value={cell.getValue()}
          field={getColumnField(columnDef)}
          fieldProps={columnDef.fieldProps}
          onChange={(newValue) => {
            void handleCellChange(rowIndex, columnId, newValue);
          }}
          readOnly={readOnly}
          disabled={disabled}
          columnId={columnId}
          columnLabel={headerText(columnDef.header)}
          rowIndex={rowIndex}
          rowData={rowData}
          size={sizeToken}
          compact={isCompact}
          linkedValue={linked?.linkedValue}
          onLinkedChange={linked?.onLinkedChange}
        />
      );
    },
    [handleCellChange, readOnly, disabled, sizeToken, label.fontSize, isCompact],
  );
};

// ---- Row cells ----

/** Per-row props every cell shares: the virtualized `render` element and the Excel-mode focus ring. */
interface CellKit {
  renderProps: { render?: 'div' };
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- spreadable host-prop bag: its keys are the underlying Tamagui element's props
  nav: () => Record<string, unknown>;
}

const makeCellKit = <TData extends DataTableData>(
  g: GridModel<TData>,
  rowIndex: number,
  cellElement: 'div' | undefined,
): CellKit => {
  let cellSlot = 0;
  return {
    renderProps: cellElement ? { render: cellElement } : {},
    nav: () => {
      const slot = cellSlot;
      cellSlot += 1;
      if (!g.excelCellNav || !g.keyboardNav.isNavigating) {
        return {};
      }
      return tableCellKeyboardProps(rowIndex === g.keyboardNav.focusedRowIndex && slot === g.focusedColIndex);
    },
  };
};

const renderSelectCell = <TData extends DataTableData>(
  g: GridModel<TData>,
  row: Row<TData>,
  rowIndex: number,
  kit: CellKit,
) => (
  <Table.Cell
    {...kit.renderProps}
    {...kit.nav()}
    cellWidth={g.selectionColWidth}
    cellHeight={g.cellHeight}
    cellLocation="first"
    justifyContent="center">
    <Checkbox
      checked={row.getIsSelected()}
      onChange={(checked) => {
        if (g.disabled) {
          return;
        }
        row.toggleSelected(checked !== false);
      }}
      disabled={g.disabled}
      checkboxProps={{
        // Row identity in the name so repeated per-row actions are
        // differentiated for screen readers (DG-A11Y-06). The
        // aria-label rides the role="checkbox" frame itself.
        'aria-label': g.deriveSelectRowLabel(row, rowIndex),
      }}
      compact={g.isCompact}
    />
  </Table.Cell>
);

const renderRowNumberCell = <TData extends DataTableData>(g: GridModel<TData>, rowIndex: number, kit: CellKit) => (
  <Table.Cell
    {...kit.renderProps}
    {...kit.nav()}
    cellWidth={g.chrome.rowNumberCol}
    cellHeight={g.cellHeight}
    cellLocation={g.enableRowSelection ? 'middle' : 'first'}>
    <Text
      fontSize={g.knobProps.sizeToken}
      color="$color10">
      {rowIndex + 1}
    </Text>
  </Table.Cell>
);

/** Tree guide lines of a nested row: one column per depth level, the last one elbowed. */
const renderTreeGuides = <TData extends DataTableData>(g: GridModel<TData>, depth: number) => (
  <View
    flexDirection="row"
    alignItems="center"
    height="100%"
    width={depth * g.chrome.indent}>
    {Array.from({ length: depth }).map((_, i) => (
      <View
        key={i}
        width={g.chrome.indent}
        height="100%"
        alignItems="center"
        justifyContent="center">
        <View
          position="absolute"
          width={1}
          height="100%"
          backgroundColor="$color6"
          left={g.chrome.indent / 2}
        />
        {i === depth - 1 && (
          <View
            position="absolute"
            height={1}
            width={g.chrome.indent / 2}
            backgroundColor="$color6"
            left={g.chrome.indent / 2}
          />
        )}
      </View>
    ))}
  </View>
);

const renderExpandToggle = <TData extends DataTableData>(g: GridModel<TData>, row: Row<TData>, rowIndex: number) => {
  const { ExpandCaretIcon, chrome, disabled, t } = g;
  if (!row.getCanExpand()) {
    return <View width={chrome.expandCol} />;
  }
  return (
    <View
      onPress={() => {
        if (disabled) {
          return;
        }
        row.toggleExpanded();
      }}
      cursor={disabled ? CURSOR_NOT_ALLOWED : CURSOR_POINTER}
      aria-disabled={disabled || undefined}
      padding="$1"
      aria-expanded={row.getIsExpanded()}
      aria-label={expandToggleLabel(t, row.getIsExpanded(), rowIndex + 1)}
      hoverStyle={{ backgroundColor: '$color4' }}
      borderRadius="$2">
      <ExpandCaretIcon
        size={chrome.iconPx}
        style={{
          transform: row.getIsExpanded() ? g.expandedCaretRotation : 'none',
        }}
      />
    </View>
  );
};

const renderExpandCell = <TData extends DataTableData>(
  g: GridModel<TData>,
  row: Row<TData>,
  rowIndex: number,
  kit: CellKit,
) => (
  <Table.Cell
    {...kit.renderProps}
    {...kit.nav()}
    cellWidth={g.chrome.expandCol + row.depth * g.chrome.indent}
    cellHeight={g.cellHeight}
    cellLocation={g.enableRowSelection || g.showRowNumbers ? 'middle' : 'first'}
    paddingLeft={0}
    paddingRight={0}>
    <View
      flexDirection="row"
      alignItems="center"
      height="100%">
      {row.depth > 0 && renderTreeGuides(g, row.depth)}
      {renderExpandToggle(g, row, rowIndex)}
    </View>
  </Table.Cell>
);

const renderDataCells = <TData extends DataTableData>(
  g: GridModel<TData>,
  row: Row<TData>,
  rowIndex: number,
  kit: CellKit,
) => {
  const cells = row.getVisibleCells();
  const hasLeadingChrome = g.enableRowSelection || g.showRowNumbers || g.enableRowExpansion;
  return cells.map((cell: Cell<TData, unknown>, cellIndex: number) => {
    const isFirstDataCell = cellIndex === 0 && !hasLeadingChrome;
    const isLastDataCell = cellIndex === cells.length - 1 && !g.showDeleteRow;
    const columnAlign = resolveColumnAlign({
      ...asDataTableColumn(cell.column.columnDef),
      id: cell.column.id,
    });

    return (
      <Table.Cell
        key={cell.id}
        {...kit.renderProps}
        {...kit.nav()}
        {...g.cellFlexProps}
        {...g.getColSizeProps(cell.column)}
        cellHeight={g.cellHeight}
        cellLocation={edgeLocation(isFirstDataCell, isLastDataCell)}
        justifyContent={alignToFlex(columnAlign)}
        data-align={columnAlign}
        {...(g.clipBodyCells ? { overflow: 'hidden' as const } : {})}
        {...pinnedCellProps(g.getStickyStyle(cell.column.id))}>
        {g.renderCellContent(cell, rowIndex, row.original)}
      </Table.Cell>
    );
  });
};

const renderDeleteCell = <TData extends DataTableData>(g: GridModel<TData>, rowIndex: number, kit: CellKit) => (
  <Table.Cell
    {...kit.renderProps}
    {...kit.nav()}
    cellWidth={g.chrome.deleteCol}
    cellHeight={g.cellHeight}
    cellLocation="last"
    justifyContent="center">
    <DeleteRowButton
      disabled={g.disabled || g.dataLength <= g.minRows}
      rowIndex={rowIndex}
      onDelete={g.handleDeleteRow}
    />
  </Table.Cell>
);

/**
 * The cells of one row. `cellElement="div"` is the virtualized escape hatch:
 * virtual rows are absolutely-positioned <div role="row"> hosts, and a real
 * <td> is not a valid <div> child (React validateDOMNesting + SSR
 * reparenting). The div cells keep role="cell" from the primitive, preserving
 * the roles-based grid semantics.
 */
export const renderRowCells = <TData extends DataTableData>(
  g: GridModel<TData>,
  row: Row<TData>,
  rowIndex: number,
  cellElement?: 'div',
) => {
  const kit = makeCellKit(g, rowIndex, cellElement);
  return (
    <>
      {g.enableRowSelection && renderSelectCell(g, row, rowIndex, kit)}
      {g.showRowNumbers && renderRowNumberCell(g, rowIndex, kit)}
      {g.enableRowExpansion && renderExpandCell(g, row, rowIndex, kit)}
      {renderDataCells(g, row, rowIndex, kit)}
      {g.showDeleteRow && !g.readOnly && renderDeleteCell(g, rowIndex, kit)}
    </>
  );
};
