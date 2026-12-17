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
import type { ReactNode, RefObject } from 'react';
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

const lastColumnKey = <TData extends DataTableData>(columns: DataTableColumn<TData>[]) => {
  const last = columns.at(-1);
  return last ? columnKey(last) : null;
};

type TranslateFn = TableInputInnerProps<DataTableData>['t'];

/** Accessible name of a row for the reorder announcements: its first column's text, else "Row N". */
const sortableRowLabel = (row: DataTableData, index: number, firstDataKey: string | null, t: TranslateFn) => {
  if (firstDataKey !== null && firstDataKey !== '') {
    const value: unknown = row[firstDataKey];
    // oxlint-disable-next-line typescript/no-base-to-string -- first-column cell values are consumer row data shown as their own text
    const text = value == null ? '' : String(value);
    if (text.trim() !== '') {
      return text;
    }
  }
  return withInterp(t('Row {{row}}', { row: index + 1 }), { row: index + 1 });
};

const getSortableId = (row: DataTableData, index: number) => String(row.id ?? index);

const useSortableGrid = <TData extends DataTableData>(
  { rows, columns, commit, t }: Pick<TableInputInnerProps<TData>, 'rows' | 'columns' | 'commit' | 't'>,
  enabled: boolean,
  gridRef: RefObject<HTMLElement | null>,
) => {
  const firstDataKey = useMemo(() => (columns.length === 0 ? null : columnKey(columns[0])), [columns]);
  const getLabel = useCallback(
    (row: TData, index: number) => sortableRowLabel(row, index, firstDataKey, t),
    [firstDataKey, t],
  );
  return useSortableRows<TData>({
    items: rows,
    getId: getSortableId,
    getLabel,
    onChange: commit,
    enabled,
    containerRef: gridRef,
    rowSelector: `[${childRowAttrs.row}]`,
  });
};

const FOCUSABLE_IN_CELL = [
  'input:not([type="hidden"]):not([disabled])',
  'textarea',
  'button',
  '[tabindex]:not([tabindex="-1"])',
];

/** After a row is added, focuses its first editable control once the row has rendered. */
const usePendingRowFocus = (rows: unknown[], gridRef: RefObject<HTMLElement | null>) => {
  const pendingFocusRef = useRef<string | null>(null);
  const markPendingFocus = useCallback((id: string) => {
    pendingFocusRef.current = id;
  }, []);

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
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `rows` is the trigger: a new row renders in the same commit that changes it
  }, [rows, gridRef]);

  return markPendingFocus;
};

const focusGridCell = (grid: HTMLElement | null, rowIndex: number, columnId: string) => {
  const cell = `[${childRowAttrs.rowIndex}="${rowIndex}"] [${childRowAttrs.columnId}="${columnId}"]`;
  const el = grid?.querySelector<HTMLElement>(FOCUSABLE_IN_CELL.map((selector) => `${cell} ${selector}`).join(', '));
  el?.focus();
};

interface GridKeyEvent {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  target: EventTarget | null;
  preventDefault: () => void;
}

/** What the grid keyboard policy needs to know about where the key landed (null when outside a data row). */
const readKeyContext = (target: Element, rowCount: number, canAddRow: boolean) => {
  const row = target.closest(`[${childRowAttrs.row}]`);
  const rowIndex = Number(row?.getAttribute(childRowAttrs.rowIndex));
  if (!row || Number.isNaN(rowIndex)) {
    return null;
  }
  return {
    rowIndex,
    rowCount,
    columnId: target.closest(`[${childRowAttrs.columnId}]`)?.getAttribute(childRowAttrs.columnId) ?? null,
    inLastDataCell: !!target.closest(`[${childRowAttrs.lastInput}="true"]`),
    field: target.closest(`[${childRowAttrs.field}]`)?.getAttribute(childRowAttrs.field) ?? null,
    tagName: target.tagName,
    listboxOpen: typeof document !== 'undefined' && !!document.querySelector('[role="listbox"]'),
    canAddRow,
  };
};

interface GridKeyDownOptions {
  locked: boolean;
  rowCount: number;
  canAddRow: boolean;
  gridRef: RefObject<HTMLElement | null>;
  onAddRow: () => void;
}

/** Tab-on-last-cell adds a row; Up/Down move to the same column in the adjacent row. */
const useGridKeyDown = ({ locked, rowCount, canAddRow, gridRef, onAddRow }: GridKeyDownOptions) =>
  useCallback(
    (e: GridKeyEvent) => {
      const { target } = e;
      if (locked || !(target instanceof Element)) {
        return;
      }
      const keyContext = readKeyContext(target, rowCount, canAddRow);
      const action = keyContext && childTableKeyAction(e, keyContext);
      if (!action) {
        return;
      }
      e.preventDefault();
      if (action.type === 'addRow') {
        onAddRow();
      } else {
        focusGridCell(gridRef.current, action.rowIndex, action.columnId);
      }
    },
    [locked, rowCount, canAddRow, gridRef, onAddRow],
  );

interface TableColumnsOptions<TData extends DataTableData> {
  columns: DataTableColumn<TData>[];
  reorderEnabled: boolean;
  showRowNumbers: boolean;
  rowDetail: boolean;
  deletable: boolean;
  chromePx: number;
}

/** The schema columns bracketed by the reorder / row-number / detail / delete chrome columns. */
const buildTableColumns = <TData extends DataTableData>({
  columns,
  reorderEnabled,
  showRowNumbers,
  rowDetail,
  deletable,
  chromePx,
}: TableColumnsOptions<TData>) => {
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
  if (deletable) {
    chrome('_actions', '', chromePx + 16, DeleteCell<TData>);
  }
  return cols;
};

type GridTable<TData extends DataTableData> = ReturnType<typeof useReactTable<TData>>;

/**
 * Body-row builders are plain functions, not components: `Table.Body` numbers
 * its direct children (zebra, aria-rowindex), so rows must be its children.
 */
const renderSkeletonRows = <TData extends DataTableData>(table: GridTable<TData>) =>
  Array.from({ length: SKELETON_ROW_COUNT }, (_, rowIndex) => (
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

interface DataRowsProps<TData extends DataTableData> {
  table: GridTable<TData>;
  columns: DataTableColumn<TData>[];
  activeRowId: string | null;
  lastDataColumnId: string | null;
  transition: ReturnType<typeof useResolvedKnobs>['knobProps']['transition'];
  onRowFocus: (rowId: string) => void;
}

const renderDataRows = <TData extends DataTableData>({
  table,
  columns,
  activeRowId,
  lastDataColumnId,
  transition,
  onRowFocus,
}: DataRowsProps<TData>) => {
  const fieldForColumn = (columnId: string) => columns.find((col) => columnKey(col) === columnId)?.field;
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
        transition={transition}
        // onFocusCapture is a web-only capture-phase handler outside
        // ThemedRowProps; the bag forwards it to the DOM <tr> (house
        // Record cast). Tracks the active row as focus enters it.
        {...{
          onFocusCapture: () => {
            onRowFocus(row.id);
          },
        }}>
        {row.getVisibleCells().map((cell) => {
          const isData = !chromeColumnIds.has(cell.column.id);
          return (
            <Table.Cell
              key={cell.id}
              {...(isData
                ? {
                    [childRowAttrs.columnId]: cell.column.id,
                    [childRowAttrs.field]: fieldForColumn(cell.column.id) ?? 'input',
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

const renderEmptyRow = (message: string) => (
  <Table.Row>
    <Table.Cell
      cellWidth="auto"
      justifyContent="center">
      <Text color="$color10">{message}</Text>
    </Table.Cell>
  </Table.Row>
);

const renderGridHeader = <TData extends DataTableData>(table: GridTable<TData>, isEmpty: boolean) => (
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
);

interface AddRowControlProps {
  skeleton: boolean;
  compact: boolean;
  disabled: boolean;
  chromePx: number;
  label: string;
  cellPad: ReturnType<typeof useTableInputChrome>['cellPad'];
  onAddRow: () => void;
}

const AddRowControl = ({ skeleton, compact, disabled, chromePx, label, cellPad, onAddRow }: AddRowControlProps) => (
  <XStack
    {...hairline.top}
    {...cellPad}>
    {skeleton ? (
      <Skeleton
        variant="rounded"
        width={100}
        height={chromePx}
      />
    ) : (
      <Button
        chromeless
        compact={compact}
        onPress={onAddRow}
        disabled={disabled}
        icon={<PlusIcon size={16} />}>
        {label}
      </Button>
    )}
  </XStack>
);

/** Visually hidden live region announcing reorder moves. */
const ReorderAnnouncer = ({ liveProps, announcement }: { liveProps: object; announcement: string }) => (
  <View
    position="absolute"
    width={1}
    height={1}
    overflow="hidden"
    opacity={0}
    pointerEvents="none"
    {...liveProps}>
    <Text>{announcement}</Text>
  </View>
);

/** Row state, editing handlers, reorder session and grid keyboard for one TableInput. */
const useTableInputGrid = <TData extends DataTableData>(props: TableInputInnerProps<TData>) => {
  const { rows, commit, columns, onCellChange, skeleton, readOnly, showAddRow, t } = props;
  const { minRows, maxRows, defaultRow, enableReorder } = props;
  const gridRef = useRef<HTMLElement | null>(null);
  const reorderEnabled = enableReorder && !readOnly && !skeleton;
  const sortable = useSortableGrid<TData>({ rows, columns, commit, t }, reorderEnabled, gridRef);
  const markPendingFocus = usePendingRowFocus(rows, gridRef);

  const rowHandlers = useTableInputRows({
    rows,
    commit,
    onCellChange,
    minRows,
    maxRows,
    defaultRow,
    onRowAdded: markPendingFocus,
  });

  const handleGridKeyDown = useGridKeyDown({
    locked: readOnly || skeleton,
    rowCount: rows.length,
    canAddRow: showAddRow && rowHandlers.canAddRow,
    gridRef,
    onAddRow: rowHandlers.handleAddRow,
  });
  return { gridRef, reorderEnabled, sortable, handleGridKeyDown, ...rowHandlers };
};

type TableInputGrid<TData extends DataTableData> = ReturnType<typeof useTableInputGrid<TData>>;
type TableInputChrome = ReturnType<typeof useTableInputChrome>;

/** The TanStack table over the rows, with the grid meta its cells read. */
const useGridTable = <TData extends DataTableData>(
  props: TableInputInnerProps<TData>,
  chrome: TableInputChrome,
  grid: TableInputGrid<TData>,
) => {
  const { rows, columns, readOnly, compact, showRowNumbers, showDeleteRow, rowDetail, detailColumns, isCellHidden, t } =
    props;
  const { theme, knobProps, chromePx } = chrome;
  const lastDataColumnId = useMemo(() => lastColumnKey(columns), [columns]);
  const deletable = showDeleteRow && !readOnly;
  const { reorderEnabled } = grid;
  const tableColumns = useMemo(
    () => buildTableColumns({ columns, reorderEnabled, showRowNumbers, rowDetail, deletable, chromePx }),
    [columns, reorderEnabled, showRowNumbers, rowDetail, deletable, chromePx],
  );

  const meta: GridMeta<TData> = {
    readOnly,
    compact,
    canDelete: grid.canDelete,
    deleteColor: String(theme.red10?.val ?? 'currentColor'),
    knobProps,
    sortable: grid.sortable,
    detailColumns,
    isCellHidden,
    t,
    changeCell: grid.handleCellChange,
    deleteRow: grid.handleDeleteRow,
    commitRowDetail: grid.handleRowDetailCommit,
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
  return { table, lastDataColumnId };
};

const TableInputInner = <TData extends DataTableData>(props: TableInputInnerProps<TData>) => {
  const { rows, columns, skeleton, readOnly, showAddRow, emptyMessage, ariaLabel, compact, t } = props;
  const chrome = useTableInputChrome(compact);
  const { knobProps, cellPad, chromePx } = chrome;
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const grid = useTableInputGrid(props);
  const { gridRef, reorderEnabled, sortable, handleGridKeyDown, canAddRow, handleAddRow } = grid;
  const { table, lastDataColumnId } = useGridTable(props, chrome, grid);

  // Empty state flips to flex so a single auto-width cell fills the row
  // (colSpan is unreliable when displayMode is overridden).
  const isEmpty = !skeleton && rows.length === 0;

  let bodyRows: ReactNode = renderDataRows({
    table,
    columns,
    activeRowId,
    lastDataColumnId,
    transition: knobProps.transition,
    onRowFocus: setActiveRowId,
  });
  if (skeleton) {
    bodyRows = renderSkeletonRows(table);
  } else if (isEmpty) {
    bodyRows = renderEmptyRow(emptyMessage);
  }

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
          {renderGridHeader(table, isEmpty)}
          <Table.Body>{bodyRows}</Table.Body>
        </Table>
        {showAddRow && !readOnly && (
          <AddRowControl
            skeleton={skeleton}
            compact={compact}
            disabled={!canAddRow}
            chromePx={chromePx}
            label={t('Add Row')}
            cellPad={cellPad}
            onAddRow={handleAddRow}
          />
        )}
        {reorderEnabled && (
          <ReorderAnnouncer
            liveProps={sortable.liveProps}
            announcement={sortable.announcement}
          />
        )}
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
