/**
 * TableInput — the child-table field (the forms↔table bridge).
 *
 * Follows the forms field contract (docs/standards/frontend/field-architecture.md):
 * - Canonical change prop is `onChange(rows)` (LC-14 ONCHANGE-CANONICAL);
 *   `onDataChange(rows)` survives as a deprecated alias that fires from the
 *   same emit site, and `onCellChange(rowIndex, columnId, value)` is a
 *   per-cell companion that fires before the row payload.
 * - Three-branch render: skeleton → standalone → form-integrated `<Field>`.
 *   The form branch resolves the form from props or `<Form>` context via
 *   `useFormField()`, registers `useResolvedValidators(required, validators)`,
 *   renders rows from `field.state.value`, and commits every mutation through
 *   `field.handleChange`.
 * - TableInput is otherwise fully controlled: standalone edits do not persist
 *   without `onChange` (see the UncontrolledStatic story).
 *
 * Row identity: added rows get a collision-free generated `id`. TableInput
 * reorders through the shared kanbanDnd machine (`enableReorder`);
 * `idx` renumbering is the ChildTable layer (MPO-22), not this field.
 * `rowDetail` opens one row as a form over `detailColumns` (RowDetailEditor);
 * `isCellHidden` blanks a cell per row, and the caller owns the rule.
 */

import { TrashIcon, PlusIcon } from '@phosphor-icons/react';
import { Button, Skeleton } from '@repo/forms';
import { Table } from '@repo/table-primitives';
import { hairline } from '@repo/theme';
import type { useResolvedKnobs } from '@repo/theme';
import { SortableHandle, SortableSessionProvider, useSortableRows } from '@repo/ui';
import { flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import type { CellContext, ColumnDef } from '@tanstack/react-table';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, View, XStack, YStack, isWeb } from 'tamagui';

import type { DataTableColumn, DataTableData } from '../../types';
import { withInterp } from '../../utils/with-interp';
import { DataTableCell } from '../DataTableCell';

import { RowDetailEditor } from './RowDetailEditor';
import { childRowAttrs, childTableKeyAction, columnKey, SKELETON_ROW_COUNT } from './shared';
import type { ChildCellHidden } from './shared';
import { TableInputShell, useTableInputChrome, useTableInputRows } from './table-input-shared';
import type { TableInputInnerProps, TableInputProps } from './table-input-shared';

const chromeColumnIds = new Set(['_reorder', '_rowNumber', '_detail', '_actions']);

/**
 * What the cell renderers read at render time. It rides on TanStack's table
 * meta so the column definitions depend on the schema alone.
 */
interface GridMeta<TData extends DataTableData> {
  readOnly: boolean;
  compact: boolean;
  canDelete: boolean;
  deleteColor: string;
  knobProps: ReturnType<typeof useResolvedKnobs>['knobProps'];
  sortable: ReturnType<typeof useSortableRows<TData>>;
  detailColumns: DataTableColumn<TData>[];
  isCellHidden?: ChildCellHidden<TData>;
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- i18next interpolation bag; values are arbitrary interpolation inputs
  t: (key: string, options?: Record<string, unknown>) => string;
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- cell editors emit the raw value of whatever type the column holds
  changeCell: (rowIndex: number, columnId: string, value: unknown) => void;
  deleteRow: (rowIndex: number) => void;
  commitRowDetail: (rowIndex: number, next: TData, changed: string[]) => void;
}

type GridCellProps<TData extends DataTableData> = CellContext<TData, unknown>;

const gridMeta = <TData extends DataTableData>({ table }: GridCellProps<TData>) =>
  // SAFETY: TableInputInner is the only table these cells render in, and it always passes a GridMeta<TData> as `meta`
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TanStack types meta as the open TableMeta; see SAFETY above
  table.options.meta as GridMeta<TData>;

// flexRender mounts each column's `cell` as a component, so these renderers
// live at module scope: a renderer created per render remounts every cell on
// a row commit, and the focused control goes with it (MPO-471, MPO-475).
const ReorderCell = <TData extends DataTableData>(props: GridCellProps<TData>) => {
  const { row } = props;
  const { sortable, t, compact } = gridMeta(props);
  return (
    <SortableHandle
      label={sortable.labels[row.index] ?? t('Row {{row}}', { row: row.index + 1 })}
      itemId={String(row.original.id ?? row.id)}
      compact={compact}
      onPointerDown={(e) => {
        sortable.onHandlePointerDown(row.index, e);
      }}
      onKeyDown={(e) => {
        sortable.onHandleKeyDown(row.index, e);
      }}
    />
  );
};

const RowNumberCell = <TData extends DataTableData>(props: GridCellProps<TData>) => {
  const { knobProps } = gridMeta(props);
  return (
    <Text
      color="$color10"
      fontSize={knobProps.label.fontSize}>
      {props.row.index + 1}
    </Text>
  );
};

const DataCell = <TData extends DataTableData>(props: GridCellProps<TData>) => {
  const { row, column } = props;
  const { isCellHidden, readOnly, compact, changeCell } = gridMeta(props);
  const columnId = column.id;
  if (isCellHidden?.(row.original, columnId, row.index)) {
    return null;
  }
  // SAFETY: DataCell is only attached to defs spread from a DataTableColumn<TData> (see tableColumns)
  const col = column.columnDef as DataTableColumn<TData>;
  return (
    <DataTableCell
      // SAFETY: columnId is columnKey(col), the row-data key this column reads
      value={row.original[columnId as keyof TData]}
      onChange={(newValue) => {
        changeCell(row.index, columnId, newValue);
      }}
      field={col.field ?? 'input'}
      fieldProps={col.fieldProps}
      readOnly={readOnly}
      compact={compact}
      columnId={columnId}
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- ColumnDef header is a string or a render function; only a string is a label
      columnLabel={typeof col.header === 'string' ? col.header : undefined}
      rowIndex={row.index}
      rowData={row.original}
    />
  );
};

const DetailCell = <TData extends DataTableData>(props: GridCellProps<TData>) => {
  const { row } = props;
  const { detailColumns, readOnly, compact, isCellHidden, commitRowDetail } = gridMeta(props);
  return (
    <RowDetailEditor
      row={row.original}
      rowIndex={row.index}
      columns={detailColumns}
      readOnly={readOnly}
      compact={compact}
      isCellHidden={isCellHidden}
      onCommit={(next, changed) => {
        commitRowDetail(row.index, next, changed);
      }}
    />
  );
};

const DeleteCell = <TData extends DataTableData>(props: GridCellProps<TData>) => {
  const { row } = props;
  const { canDelete, compact, knobProps, deleteColor, deleteRow, t } = gridMeta(props);
  return (
    <Button
      chromeless
      compact={compact}
      onPress={() => {
        deleteRow(row.index);
      }}
      disabled={!canDelete}
      hitSlop={knobProps.nestedControl.hitSlop}
      aria-label={withInterp(t('Delete row {{row}}', { row: row.index + 1 }), {
        row: row.index + 1,
      })}>
      <TrashIcon
        size={16}
        color={deleteColor}
      />
    </Button>
  );
};

// oxlint-disable-next-line react-doctor/no-giant-component -- one grid controller: row CRUD, keyboard, reorder and focus share the same rows/commit state
const TableInputInner = <TData extends DataTableData>({
  rows,
  commit,
  columns,
  onCellChange,
  skeleton,
  readOnly,
  showRowNumbers,
  showAddRow,
  showDeleteRow,
  minRows,
  maxRows,
  defaultRow,
  emptyMessage,
  ariaLabel,
  compact,
  enableReorder,
  rowDetail,
  detailColumns,
  isCellHidden,
  t,
}: TableInputInnerProps<TData>) => {
  const { theme, knobProps, cellPad, chromePx } = useTableInputChrome(compact);
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const pendingFocusRef = useRef<string | null>(null);
  const gridRef = useRef<HTMLElement | null>(null);
  const reorderEnabled = enableReorder && !readOnly && !skeleton;

  const firstDataKey = useMemo(() => {
    if (columns.length === 0) {
      return null;
    }
    const [first] = columns;
    return columnKey(first);
  }, [columns]);

  const getSortableId = useCallback((row: TData, index: number) => String(row.id ?? index), []);
  const getSortableLabel = useCallback(
    (row: TData, index: number) => {
      if (firstDataKey !== null && firstDataKey !== '') {
        // SAFETY: firstDataKey is columnKey() of a column of this row type
        const value = row[firstDataKey as keyof TData];
        if (value != null && String(value).trim() !== '') {
          return String(value);
        }
      }
      return withInterp(t('Row {{row}}', { row: index + 1 }), { row: index + 1 });
    },
    [firstDataKey, t],
  );

  const sortable = useSortableRows<TData>({
    items: rows,
    getId: getSortableId,
    getLabel: getSortableLabel,
    onChange: commit,
    enabled: reorderEnabled,
    containerRef: gridRef,
    rowSelector: `[${childRowAttrs.row}]`,
  });

  const lastDataColumnId = useMemo(() => {
    const last = columns.at(-1);
    if (!last) {
      return null;
    }
    return columnKey(last);
  }, [columns]);

  const markPendingFocus = useCallback((id: string) => {
    pendingFocusRef.current = id;
  }, []);

  const { handleCellChange, handleAddRow, handleDeleteRow, handleRowDetailCommit, canAddRow, canDelete } =
    useTableInputRows({
      rows,
      commit,
      onCellChange,
      minRows,
      maxRows,
      defaultRow,
      onRowAdded: markPendingFocus,
    });

  useEffect(() => {
    const id = pendingFocusRef.current;
    if (id === null || id === '' || typeof document === 'undefined') {
      return;
    }
    pendingFocusRef.current = null;
    const focus = () => {
      const row = gridRef.current?.querySelector(`[${childRowAttrs.rowId}="${id}"]`);
      const el = row?.querySelector<HTMLElement>(
        `[${childRowAttrs.columnId}] input:not([type="hidden"]):not([type="checkbox"]):not([disabled]), [${childRowAttrs.columnId}] textarea, [${childRowAttrs.columnId}] button, [${childRowAttrs.columnId}] [tabindex]:not([tabindex="-1"])`,
      );
      el?.focus();
    };
    requestAnimationFrame(focus);
  }, [rows]);

  const focusCell = useCallback((rowIndex: number, columnId: string) => {
    const el = gridRef.current?.querySelector<HTMLElement>(
      `[${childRowAttrs.rowIndex}="${rowIndex}"] [${childRowAttrs.columnId}="${columnId}"] input:not([type="hidden"]):not([disabled]), [${childRowAttrs.rowIndex}="${rowIndex}"] [${childRowAttrs.columnId}="${columnId}"] textarea, [${childRowAttrs.rowIndex}="${rowIndex}"] [${childRowAttrs.columnId}="${columnId}"] button, [${childRowAttrs.rowIndex}="${rowIndex}"] [${childRowAttrs.columnId}="${columnId}"] [tabindex]:not([tabindex="-1"])`,
    );
    el?.focus();
  }, []);

  const handleGridKeyDown = useCallback(
    (e: {
      key: string;
      shiftKey: boolean;
      altKey: boolean;
      metaKey: boolean;
      ctrlKey: boolean;
      target: EventTarget | null;
      preventDefault: () => void;
    }) => {
      if (readOnly || skeleton) {
        return;
      }
      const { target } = e;
      if (!(target instanceof Element)) {
        return;
      }
      const row = target.closest(`[${childRowAttrs.row}]`);
      if (!row) {
        return;
      }
      const rowIndex = Number(row.getAttribute(childRowAttrs.rowIndex));
      if (Number.isNaN(rowIndex)) {
        return;
      }
      const action = childTableKeyAction(e, {
        rowIndex,
        rowCount: rows.length,
        columnId: target.closest(`[${childRowAttrs.columnId}]`)?.getAttribute(childRowAttrs.columnId) ?? null,
        inLastDataCell: !!target.closest(`[${childRowAttrs.lastInput}="true"]`),
        field: target.closest(`[${childRowAttrs.field}]`)?.getAttribute(childRowAttrs.field) ?? null,
        tagName: target.tagName,
        listboxOpen: typeof document !== 'undefined' && !!document.querySelector('[role="listbox"]'),
        canAddRow: showAddRow && canAddRow,
      });
      if (!action) {
        return;
      }
      e.preventDefault();
      if (action.type === 'addRow') {
        handleAddRow();
      } else {
        focusCell(action.rowIndex, action.columnId);
      }
    },
    [readOnly, skeleton, rows.length, showAddRow, canAddRow, handleAddRow, focusCell],
  );

  const tableColumns = useMemo(() => {
    const cols: ColumnDef<TData>[] = [];
    const chrome = (id: string, header: string, size: number, cell: ColumnDef<TData>['cell']) =>
      cols.push({ id, header, size, cell });

    if (reorderEnabled) {
      chrome('_reorder', '', chromePx + 16, ReorderCell<TData>);
    }
    if (showRowNumbers) {
      chrome('_rowNumber', '#', Math.max(36, chromePx), RowNumberCell<TData>);
    }
    for (const col of columns) {
      // SAFETY: a DataTableColumn is a ColumnDef plus kit-only fields; the spread keeps it a valid def
      cols.push({ ...col, id: columnKey(col), cell: DataCell<TData> } as ColumnDef<TData>);
    }
    if (rowDetail) {
      chrome('_detail', '', chromePx + 16, DetailCell<TData>);
    }
    if (showDeleteRow && !readOnly) {
      chrome('_actions', '', chromePx + 16, DeleteCell<TData>);
    }

    return cols;
  }, [columns, reorderEnabled, showRowNumbers, rowDetail, showDeleteRow, readOnly, chromePx]);

  const meta: GridMeta<TData> = {
    readOnly,
    compact,
    canDelete,
    deleteColor: String(theme.red10?.val ?? 'currentColor'),
    knobProps,
    sortable,
    detailColumns,
    isCellHidden,
    t,
    changeCell: handleCellChange,
    deleteRow: handleDeleteRow,
    commitRowDetail: handleRowDetailCommit,
  };

  // oxlint-disable-next-line react/incompatible-library -- the TanStack Table instance is read fresh each render; no memoized child depends on its identity
  const table = useReactTable({
    data: rows,
    columns: tableColumns,
    getCoreRowModel: getCoreRowModel(),
    // Stable row identity: keeps in-cell editor drafts pinned to their data
    // row across deletes instead of following the positional index.
    getRowId: (row, index) => String(row.id ?? index),
    meta,
  });

  // Empty state flips to flex so a single auto-width cell fills the row
  // (colSpan is unreliable when displayMode is overridden).
  const isEmpty = !skeleton && rows.length === 0;
  const showAdd = showAddRow && !readOnly;

  const addRowContent = skeleton ? (
    <Skeleton
      variant="rounded"
      width={100}
      height={chromePx}
    />
  ) : (
    <Button
      chromeless
      compact={compact}
      onPress={handleAddRow}
      disabled={!canAddRow}
      icon={<PlusIcon size={16} />}>
      {t('Add Row')}
    </Button>
  );
  const addRowControl = showAdd ? (
    <XStack
      {...hairline.top}
      {...cellPad}>
      {addRowContent}
    </XStack>
  ) : null;

  const fieldForColumn = (columnId: string) => columns.find((col) => columnKey(col) === columnId)?.field;

  const renderBodyRows = () => {
    if (skeleton) {
      return Array.from({ length: SKELETON_ROW_COUNT }, (_, rowIndex) => (
        <Table.Row key={`skeleton-${rowIndex}`}>
          {table.getAllLeafColumns().map((column) => (
            <Table.Cell key={column.id}>
              {column.id === '_actions' || column.id === '_reorder' || column.id === '_detail' ? null : (
                <Skeleton
                  variant="rounded"
                  width={column.id === '_rowNumber' ? 16 : '70%'}
                  height={16}
                />
              )}
            </Table.Cell>
          ))}
        </Table.Row>
      ));
    }
    if (isEmpty) {
      return (
        <Table.Row>
          <Table.Cell
            cellWidth="auto"
            justifyContent="center">
            <Text color="$color10">{emptyMessage}</Text>
          </Table.Cell>
        </Table.Row>
      );
    }
    return table.getRowModel().rows.map((row) => {
      const isActive = activeRowId === row.id;
      return (
        <Table.Row
          key={row.id}
          {...{ [childRowAttrs.row]: 'true' }}
          {...{ [childRowAttrs.rowId]: row.id }}
          {...{ [childRowAttrs.rowIndex]: String(row.index) }}
          {...{ [childRowAttrs.active]: isActive ? 'true' : undefined }}
          backgroundColor={isActive ? '$color3' : undefined}
          hoverStyle={{ backgroundColor: '$backgroundHover' }}
          transition={knobProps.transition}
          // onFocusCapture is a web-only capture-phase handler outside
          // ThemedRowProps; the bag forwards it to the DOM <tr> (house
          // Record cast). Tracks the active row as focus enters it.
          {...{
            onFocusCapture: () => {
              setActiveRowId(row.id);
            },
          }}>
          {row.getVisibleCells().map((cell) => {
            const isData = !chromeColumnIds.has(cell.column.id);
            const field = fieldForColumn(cell.column.id);
            return (
              <Table.Cell
                key={cell.id}
                {...(isData
                  ? {
                      [childRowAttrs.columnId]: cell.column.id,
                      [childRowAttrs.field]: field ?? 'input',
                      [childRowAttrs.lastInput]: cell.column.id === lastDataColumnId ? 'true' : undefined,
                    }
                  : null)}>
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </Table.Cell>
            );
          })}
        </Table.Row>
      );
    });
  };

  return (
    <SortableSessionProvider sourceId={sortable.session?.id ?? null}>
      <YStack
        // SAFETY: on web the YStack renders a DOM element, which is what gridRef holds
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- tamagui's ref type is the native view; see SAFETY above
        ref={gridRef as never}
        {...knobProps.surface}
        {...knobProps.borderRadiusNested}
        elevation={knobProps.elevation}
        overflow="hidden"
        // SAFETY: web-only DOM keydown; the handler reads only fields every DOM KeyboardEvent carries
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- tamagui types onKeyDown for its own event; see SAFETY above
        {...(isWeb ? { onKeyDown: handleGridKeyDown as never } : null)}>
        <Table
          aria-label={ariaLabel}
          aria-busy={skeleton || undefined}
          borderWidth={0}
          borderRadius={0}
          elevation={undefined}
          {...(isEmpty ? { displayMode: 'flex' as const } : null)}>
          <Table.Head>
            {table.getHeaderGroups().map((headerGroup) => (
              <Table.Row key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <Table.HeaderCell
                    key={header.id}
                    style={{
                      width: header.getSize(),
                      ...(isEmpty && !chromeColumnIds.has(header.column.id) ? { flexGrow: 1 } : null),
                    }}>
                    {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                  </Table.HeaderCell>
                ))}
              </Table.Row>
            ))}
          </Table.Head>
          <Table.Body>{renderBodyRows()}</Table.Body>
        </Table>
        {addRowControl}
        {reorderEnabled ? (
          <View
            position="absolute"
            width={1}
            height={1}
            overflow="hidden"
            opacity={0}
            pointerEvents="none"
            {...sortable.liveProps}>
            <Text>{sortable.announcement}</Text>
          </View>
        ) : null}
      </YStack>
    </SortableSessionProvider>
  );
};

export type { TableInputProps } from './table-input-shared';

export const TableInput = <TData extends DataTableData = DataTableData>(props: TableInputProps<TData>) => {
  // Generic JSX (`<TableInputInner<TData> …/>`) breaks one-dev's source
  // annotation transform; instantiate the type argument outside JSX instead.
  const Inner = TableInputInner<TData>;
  return (
    <TableInputShell
      {...props}
      Inner={Inner}
    />
  );
};
