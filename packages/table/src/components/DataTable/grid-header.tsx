/** The DataTable grid header: select-all, chrome columns, and one cell per column (sort, filter, pin, resize, drag). */

import { CaretDownIcon, CaretUpDownIcon } from '@phosphor-icons/react';
import { Checkbox } from '@repo/forms';
import { Table } from '@repo/table-primitives';
import { ensureFocusVisibleRing } from '@repo/theme';
import { Tooltip } from '@repo/ui';
import { flexRender } from '@tanstack/react-table';
import type { Header, HeaderGroup } from '@tanstack/react-table';
import type React from 'react';
import { Text, View, isWeb } from 'tamagui';

import type { DataTableColumn, DataTableData } from '../../types';
import { alignToFlex } from '../../utils/column-align';
import { mapFieldToFilterType } from '../../utils/filter-fields';
import { withInterp } from '../../utils/with-interp';
import { ColumnHeaderFilter } from '../ColumnHeaderFilter';

import type { GridModel } from './grid-model';
import {
  CURSOR_NOT_ALLOWED,
  CURSOR_POINTER,
  ariaSortFor,
  asDataTableColumn,
  edgeLocation,
  getColumnField,
  headerText,
  pinnedCellProps,
  resolveColumnAlign,
} from './root-helpers';

type SortDirection = false | 'asc' | 'desc';

const hasLeadingChrome = <TData extends DataTableData>(g: GridModel<TData>) =>
  g.enableRowSelection || g.showRowNumbers || g.enableRowExpansion;

const sortTooltipFor = <TData extends DataTableData>(g: GridModel<TData>, direction: SortDirection) => {
  if (direction === 'asc') {
    return g.t('Sorted ascending (click to sort descending)');
  }
  if (direction === 'desc') {
    return g.t('Sorted descending (click to clear)');
  }
  return g.t('Click to sort (Shift+click for multi-sort)');
};

// ---- Leading chrome cells ----

const renderSelectAllCell = <TData extends DataTableData>(g: GridModel<TData>) => {
  const { table, selectAllScope } = g;
  const filtered = selectAllScope === 'filtered';
  return (
    <Table.HeaderCell
      cellWidth={g.selectionColWidth}
      cellHeight={g.cellHeight}
      cellLocation="first"
      justifyContent="center">
      <Checkbox
        checked={g.selectAllIndeterminate ? 'indeterminate' : g.selectAllChecked}
        disabled={g.disabled}
        onChange={(checked) => {
          if (g.disabled || checked === 'indeterminate') {
            return;
          }
          const isAll = filtered ? table.getIsAllRowsSelected() : table.getIsAllPageRowsSelected();
          if (checked !== isAll) {
            g.toggleSelectAll();
          }
        }}
        checkboxProps={{
          'aria-label': filtered ? g.t('Select all matching rows') : g.t('Select all rows on page'),
        }}
        compact={g.isCompact}
      />
    </Table.HeaderCell>
  );
};

const renderRowNumberHeaderCell = <TData extends DataTableData>(g: GridModel<TData>) => (
  <Table.HeaderCell
    cellWidth={g.chrome.rowNumberCol}
    cellHeight={g.cellHeight}
    cellLocation={g.enableRowSelection ? 'middle' : 'first'}>
    <Text
      fontSize={g.knobProps.sizeToken}
      fontWeight="600">
      #
    </Text>
  </Table.HeaderCell>
);

const renderExpandHeaderCell = <TData extends DataTableData>(g: GridModel<TData>) => (
  <Table.HeaderCell
    cellWidth={g.chrome.expandCol}
    cellHeight={g.cellHeight}
    cellLocation={g.enableRowSelection || g.showRowNumbers ? 'middle' : 'first'}>
    <View width={14} />
  </Table.HeaderCell>
);

// ---- Header cell parts ----

const renderSortGlyph = <TData extends DataTableData>(g: GridModel<TData>, direction: SortDirection) => {
  const glyph = { size: g.chrome.iconPx, color: 'var(--color11)' };
  if (direction === 'asc') {
    return <CaretDownIcon {...glyph} />;
  }
  if (direction === 'desc') {
    return (
      <CaretDownIcon
        {...glyph}
        style={{ transform: 'rotate(180deg)' }}
      />
    );
  }
  return <CaretUpDownIcon {...glyph} />;
};

/**
 * LC-10 (MPO-336): only the label yields to a narrow column; the glyphs keep
 * their size or they paint into the next one.
 */
const renderHeaderLabel = <TData extends DataTableData>(
  g: GridModel<TData>,
  header: Header<TData, unknown>,
  isRightAligned: boolean,
  isSortable: boolean,
  direction: SortDirection,
) => (
  <View
    flexDirection="row"
    gap="$2"
    alignItems="center"
    flexGrow={isRightAligned ? 0 : 1}
    flexShrink={1}
    flexBasis="auto"
    minWidth={0}
    justifyContent={isRightAligned ? 'flex-end' : undefined}>
    <Text
      fontSize={g.knobProps.sizeToken}
      userSelect="none"
      flexShrink={1}
      minWidth={0}
      textAlign={isRightAligned ? 'right' : undefined}
      data-header-label=""
      {...(isWeb ? { style: { overflowWrap: 'anywhere' } } : {})}>
      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
    </Text>
    {isSortable && (
      <Tooltip content={sortTooltipFor(g, direction)}>
        <View
          aria-hidden={true}
          role="presentation"
          flexShrink={0}>
          {renderSortGlyph(g, direction)}
        </View>
      </Tooltip>
    )}
  </View>
);

/** The per-column filter funnel and the pin cycle control. */
const renderHeaderControls = <TData extends DataTableData>(
  g: GridModel<TData>,
  header: Header<TData, unknown>,
  columnDef: DataTableColumn,
) => {
  const { column } = header;
  return (
    <View
      flexDirection="row"
      gap="$1"
      alignItems="center"
      flexShrink={0}>
      {g.enableFiltering && column.getCanFilter() && (
        <ColumnHeaderFilter
          columnId={column.id}
          columnLabel={headerText(column.columnDef.header) ?? column.id}
          columnType={mapFieldToFilterType(getColumnField(asDataTableColumn(column.columnDef)))}
          filterValue={column.getFilterValue()}
          onFilterChange={(value) => {
            column.setFilterValue(value);
          }}
          isFiltered={column.getIsFiltered()}
          options={columnDef.fieldProps?.options}
        />
      )}
      {g.pinning && g.enableColumnPinning && (
        /* One compact cycle control per header
           (left → right → unpin) — two full
           buttons crowded the header (owner). */
        <g.pinning.PinButton columnId={column.id} />
      )}
    </View>
  );
};

const renderResizeHandle = <TData extends DataTableData>(
  g: GridModel<TData>,
  header: Header<TData, unknown>,
  columnDef: DataTableColumn,
) => {
  const { column } = header;
  if (!g.enableColumnResizing || !column.getCanResize()) {
    return null;
  }
  const resizeHandler = header.getResizeHandler();
  const columnName = headerText(columnDef.header) ?? column.id;
  return (
    <View
      position="absolute"
      right={-4}
      top={0}
      height={2000}
      width={8}
      cursor="col-resize"
      onMouseDown={resizeHandler}
      onTouchStart={resizeHandler}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View is the cross-platform primitive (no <hr> on RN); role supplies the resize-handle semantics
      role="separator"
      aria-valuenow={header.getSize()}
      aria-valuemin={column.columnDef.minSize ?? 0}
      aria-valuemax={column.columnDef.maxSize ?? Number.MAX_SAFE_INTEGER}
      aria-label={withInterp(g.t('Resize {{column}} column', { column: columnName }), { column: columnName })}
      style={{ touchAction: 'none' }}
      zIndex={10}
    />
  );
};

/**
 * Keyboard operability (WCAG 2.1.1): the sort control must not be
 * mouse-only — Tab reaches sortable headers, Enter/Space toggles (Shift held
 * = multi-sort, same as shift+click). Disabled tables drop the handlers (the
 * root inert already blocks focus on web).
 */
const headerSortProps = <TData extends DataTableData>(
  g: GridModel<TData>,
  header: Header<TData, unknown>,
  isSortable: boolean,
) => {
  if (!isSortable || g.disabled) {
    return {};
  }
  const toggle = header.column.getToggleSortingHandler();
  if (!isWeb) {
    return { onPress: toggle };
  }
  return {
    onPress: toggle,
    tabIndex: 0,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        toggle?.(e);
      }
    },
    focusVisibleStyle: ensureFocusVisibleRing({ outlineOffset: -2 }),
  };
};

const headerDndProps = <TData extends DataTableData>(g: GridModel<TData>, columnId: string) => {
  const { dnd } = g;
  if (!dnd || g.disabled) {
    return {};
  }
  return {
    draggable: true,
    onDragStart: (e: React.DragEvent<HTMLElement>) => {
      dnd.onDragStart(e, columnId);
    },
    onDragOver: dnd.onDragOver,
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      dnd.onDrop(e, columnId);
    },
  };
};

const headerCursor = <TData extends DataTableData>(g: GridModel<TData>, isSortable: boolean) => {
  if (g.disabled) {
    return CURSOR_NOT_ALLOWED;
  }
  return isSortable ? CURSOR_POINTER : 'default';
};

const renderHeaderCell = <TData extends DataTableData>(
  g: GridModel<TData>,
  header: Header<TData, unknown>,
  headerIndex: number,
  headerCount: number,
) => {
  const { column } = header;
  const isSortable = column.getCanSort();
  const direction = column.getIsSorted();
  const columnDef = asDataTableColumn(column.columnDef);
  const columnAlign = resolveColumnAlign({ ...columnDef, id: column.id });
  const isRightAligned = columnAlign === 'right';
  const isFirst = headerIndex === 0 && !hasLeadingChrome(g);
  const isLast = headerIndex === headerCount - 1 && !(g.showDeleteRow && !g.readOnly);

  return (
    <Table.HeaderCell
      key={header.id}
      id={`${column.id}-header`}
      {...headerSortProps(g, header, isSortable)}
      cursor={headerCursor(g, isSortable)}
      position="relative"
      cellLocation={edgeLocation(isFirst, isLast)}
      justifyContent={alignToFlex(columnAlign)}
      data-align={columnAlign}
      aria-sort={ariaSortFor(isSortable, direction)}
      {...headerDndProps(g, column.id)}
      {...g.cellFlexProps}
      {...g.getColSizeProps(column)}
      {...pinnedCellProps(g.getStickyStyle(column.id))}>
      <View
        flexDirection="row"
        flexWrap="wrap"
        gap="$2"
        alignItems="center"
        justifyContent={isRightAligned ? 'flex-end' : 'space-between'}
        flex={1}
        minWidth={0}>
        {renderHeaderLabel(g, header, isRightAligned, isSortable, direction)}
        {renderHeaderControls(g, header, columnDef)}
      </View>
      {renderResizeHandle(g, header, columnDef)}
    </Table.HeaderCell>
  );
};

const renderHeaderRow = <TData extends DataTableData>(
  g: GridModel<TData>,
  headerGroup: HeaderGroup<TData>,
  rowIndex: number,
) => {
  const radius = g.hasToolbar ? '$0' : g.knobProps.borderRadiusNested.borderRadius;
  return (
    <Table.Row
      key={headerGroup.id}
      // SAFETY: widening only; the legacy `background` flag is forwarded untyped as before
      // oxlint-disable-next-line anti-slop/no-known-value-widening -- the themed row props reject a boolean `background`; the flag is kept for parity
      {...({ background: true } as object)}
      {...{
        backgroundColor: '$color2' as const,
        rowLocation: g.rowLocationFor(rowIndex),
        borderTopRightRadius: radius,
        borderTopLeftRadius: radius,
        borderBottomLeftRadius: '$0',
        borderBottomRightRadius: '$0',
        'aria-rowindex': rowIndex,
      }}>
      {g.enableRowSelection && renderSelectAllCell(g)}
      {g.showRowNumbers && renderRowNumberHeaderCell(g)}
      {g.enableRowExpansion && renderExpandHeaderCell(g)}
      {headerGroup.headers.map((header, headerIndex) =>
        renderHeaderCell(g, header, headerIndex, headerGroup.headers.length),
      )}
      {g.showDeleteRow && !g.readOnly && (
        <Table.HeaderCell
          cellWidth={g.chrome.deleteCol}
          cellHeight={g.cellHeight}
          cellLocation="last"
        />
      )}
    </Table.Row>
  );
};

export const renderTableHead = <TData extends DataTableData>(g: GridModel<TData>) => (
  <Table.Head
    zIndex="$1"
    aria-label={g.t('Table headers')}>
    {g.headerGroups.map((headerGroup) => {
      g.rowCounter.current += 1;
      return renderHeaderRow(g, headerGroup, g.rowCounter.current);
    })}
  </Table.Head>
);
