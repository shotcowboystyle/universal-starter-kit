/**
 * Grid builders of the native DataTable root: header, body (flow or
 * FlashList), footer, and row cells. Plain functions rather than components,
 * because `Table` inspects its direct children's element types.
 */

import { CaretDownIcon, CaretUpDownIcon } from '@phosphor-icons/react';
import { Table } from '@repo/table-primitives';
import { EmptyState } from '@repo/ui';
import { FlashList } from '@shopify/flash-list';
import { flexRender } from '@tanstack/react-table';
import type { ColumnDefTemplate, Header, HeaderGroup, Row, SortDirection } from '@tanstack/react-table';
import React from 'react';
import type { FontSizeTokens } from 'tamagui';
import { Text, View } from 'tamagui';

import type { DataTableData } from '../../types';
import { INFINITE_TRIGGER_ROWS } from '../../utils/pagination-defaults';
import { withInterp } from '../../utils/with-interp';

import { rowIntentProps } from './data-table-chrome';
import { rowZebraAttr } from './DataTableMobileCards';
import { DeleteRowButton, ExpandedSubRow, expandToggleLabel } from './DataTableRowParts';
import type { NativeModel } from './native-model';
import { ariaSortFor, edgeLocation } from './root-helpers';
import { tableRowStateProps } from './row-state-chrome';

// ---- Cell content ----

/** The template's output: a render function is called with the context, a static value is used as-is. */
// oxlint-disable-next-line typescript/promise-function-async -- returns a ReactNode; React 19's ReactNode union includes Promise
const renderTemplate = <TProps extends object>(cellDef: ColumnDefTemplate<TProps> | undefined, ctx: TProps) =>
  // SAFETY: a column template renders a ReactNode (TanStack's flexRender contract)
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, anti-slop/no-runtime-typeof -- TanStack types the template's render function as returning any; typeof tells a template function from a static value
  (typeof cellDef === 'function' ? cellDef(ctx) : cellDef) as React.ReactNode;

const isBareText = (value: unknown): value is number | string => typeof value === 'string' || typeof value === 'number';

const fontSizeProp = (fontSize: FontSizeTokens | undefined) => (fontSize === undefined ? {} : { fontSize });

/**
 * Renders a tanstack cell definition natively. RN drops raw string/number
 * children inside a View ("Text strings must be rendered within a <Text>
 * component"), and both tanstack's default cell and common custom cells
 * (`cell: (info) => info.getValue()`) return primitives — on native those
 * cells rendered blank. flexRender defers the call into an element, hiding
 * the primitive from the caller, so this wrapper calls the renderer in its
 * own render (hooks stay legal — same stability as flexRender's element)
 * and wraps primitive output in <Text>.
 */
// oxlint-disable-next-line typescript/promise-function-async -- returns a ReactNode; React 19's ReactNode union includes Promise
const NativeCellContent = <TProps extends object>({
  cellDef,
  ctx,
  fontSize,
}: {
  cellDef: ColumnDefTemplate<TProps> | undefined;
  ctx: TProps;
  fontSize?: FontSizeTokens;
}) => {
  const rendered = renderTemplate(cellDef, ctx);
  if (isBareText(rendered)) {
    return <Text {...fontSizeProp(fontSize)}>{String(rendered)}</Text>;
  }
  return rendered ?? null;
};

// ---- Header ----

const SortIndicator = ({ direction, iconPx }: { direction: false | SortDirection; iconPx: number }) => (
  <Text
    aria-hidden={true}
    role="presentation"
    color={direction === false ? '$color8' : '$color10'}>
    {direction === 'asc' && <CaretDownIcon size={iconPx} />}
    {direction === 'desc' && (
      <CaretDownIcon
        size={iconPx}
        style={{ transform: 'rotate(180deg)' }}
      />
    )}
    {direction === false && <CaretUpDownIcon size={iconPx} />}
  </Text>
);

const headerCursor = (disabled: boolean, sortable: boolean): 'not-allowed' | 'pointer' | 'default' => {
  if (disabled) {
    return 'not-allowed';
  }
  return sortable ? 'pointer' : 'default';
};

const renderHeaderCell = <TData extends DataTableData>(
  m: NativeModel<TData>,
  header: Header<TData, unknown>,
  isLastHeader: boolean,
) => {
  const { chrome, knobProps, pinning, disabled } = m;
  const isSortable = header.column.getCanSort();
  const direction = header.column.getIsSorted();
  return (
    <Table.HeaderCell
      key={header.id}
      id={`${header.column.id}-header`}
      onPress={isSortable && !disabled ? header.column.getToggleSortingHandler() : undefined}
      cursor={headerCursor(disabled, isSortable)}
      position="relative"
      aria-sort={ariaSortFor(isSortable, direction)}
      {...m.getColSizeProps(header.column, isLastHeader)}>
      <View
        flexDirection="row"
        gap="$2"
        alignItems="center"
        justifyContent="flex-start"
        flex={1}>
        <Text
          fontSize={knobProps.sizeToken}
          selectable={false}
          userSelect="none">
          {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
        </Text>
        {isSortable && (
          <SortIndicator
            direction={direction}
            iconPx={chrome.iconPx}
          />
        )}
        {pinning && (
          <View
            flexDirection="row"
            gap="$1">
            {/* One compact cycle control (left → right → unpin) mirrors web. */}
            <pinning.PinButton columnId={header.column.id} />
          </View>
        )}
      </View>
    </Table.HeaderCell>
  );
};

const renderHeaderRow = <TData extends DataTableData>(
  m: NativeModel<TData>,
  headerGroup: HeaderGroup<TData>,
  groupIndex: number,
) => {
  const { chrome, knobProps, cellHeight, showRowNumbers, enableRowExpansion, showDeleteRow, readOnly } = m;
  const { headers } = headerGroup;
  return (
    <Table.Row
      key={headerGroup.id}
      backgroundColor="$color2"
      rowLocation={groupIndex === 0 ? 'first' : 'middle'}
      borderTopRightRadius={knobProps.borderRadiusNested.borderRadius}
      borderTopLeftRadius={knobProps.borderRadiusNested.borderRadius}
      borderBottomLeftRadius="$0"
      borderBottomRightRadius="$0"
      aria-rowindex={groupIndex}>
      {showRowNumbers && (
        <Table.HeaderCell
          cellWidth={chrome.rowNumberCol}
          cellHeight={cellHeight}>
          <Text
            fontSize={knobProps.sizeToken}
            fontWeight="600">
            #
          </Text>
        </Table.HeaderCell>
      )}
      {enableRowExpansion && (
        <Table.HeaderCell
          cellWidth={chrome.expandCol}
          cellHeight={cellHeight}>
          <View width={chrome.iconPx} />
        </Table.HeaderCell>
      )}
      {headers.map((header, headerIndex) =>
        renderHeaderCell(m, header, headerIndex === headers.length - 1 && !showDeleteRow),
      )}
      {showDeleteRow && !readOnly && (
        <Table.HeaderCell
          cellWidth={chrome.deleteCol}
          cellHeight={cellHeight}
          cellLocation="last"
        />
      )}
    </Table.Row>
  );
};

export const renderNativeHead = <TData extends DataTableData>(m: NativeModel<TData>) => (
  <Table.Head
    zIndex="$1"
    aria-label="Table headers">
    {m.headerGroups.map((headerGroup, groupIndex) => renderHeaderRow(m, headerGroup, groupIndex))}
  </Table.Head>
);

// ---- Footer ----

export const renderNativeFoot = <TData extends DataTableData>(footerGroups: HeaderGroup<TData>[]) =>
  footerGroups.length > 0 ? (
    <Table.Foot>
      {footerGroups.map((footerGroup) => (
        <Table.Row key={footerGroup.id}>
          {footerGroup.headers.map((header) => (
            <Table.Cell key={header.id}>
              {header.isPlaceholder ? null : (
                <NativeCellContent
                  cellDef={header.column.columnDef.footer}
                  ctx={header.getContext()}
                />
              )}
            </Table.Cell>
          ))}
        </Table.Row>
      ))}
    </Table.Foot>
  ) : null;

// ---- Row cells ----

const renderRowNumberCell = <TData extends DataTableData>(m: NativeModel<TData>, rowIndex: number) => (
  <Table.Cell
    cellWidth={m.chrome.rowNumberCol}
    cellHeight={m.cellHeight}
    cellLocation="first">
    <Text
      fontSize={m.knobProps.sizeToken}
      color="$color10">
      {rowIndex + 1}
    </Text>
  </Table.Cell>
);

const renderExpandToggle = <TData extends DataTableData>(m: NativeModel<TData>, row: Row<TData>, rowIndex: number) => {
  const { disabled, chrome, ExpandCaretIcon, expandedCaretRotation, t } = m;
  const expanded = row.getIsExpanded();
  return (
    <View
      onPress={() => {
        if (disabled) {
          return;
        }
        row.toggleExpanded();
      }}
      cursor={disabled ? 'not-allowed' : 'pointer'}
      aria-disabled={disabled || undefined}
      padding="$1"
      aria-expanded={expanded}
      aria-label={expandToggleLabel(t, expanded, rowIndex + 1)}>
      <ExpandCaretIcon
        size={chrome.iconPx}
        style={{ transform: expanded ? expandedCaretRotation : 'none' }}
      />
    </View>
  );
};

const renderExpandCell = <TData extends DataTableData>(m: NativeModel<TData>, row: Row<TData>, rowIndex: number) => (
  <Table.Cell
    cellWidth={m.chrome.expandCol}
    cellHeight={m.cellHeight}
    cellLocation={m.showRowNumbers ? 'middle' : 'first'}>
    {row.getCanExpand() ? renderExpandToggle(m, row, rowIndex) : <View width={m.chrome.iconPx} />}
  </Table.Cell>
);

const renderDataCells = <TData extends DataTableData>(m: NativeModel<TData>, row: Row<TData>, rowIndex: number) => {
  const cells = row.getVisibleCells();
  const hasLeadingChrome = m.showRowNumbers || m.enableRowExpansion;
  return cells.map((cell, cellIndex) => {
    const isFirstDataCell = cellIndex === 0 && !hasLeadingChrome;
    const isLastDataCell = cellIndex === cells.length - 1 && !m.showDeleteRow;
    return (
      <Table.Cell
        key={cell.id}
        {...m.getColSizeProps(cell.column, isLastDataCell)}
        cellHeight={m.cellHeight}
        cellLocation={edgeLocation(isFirstDataCell, isLastDataCell)}
        minWidth={0}>
        {m.renderCellContent(cell, rowIndex, row.original)}
      </Table.Cell>
    );
  });
};

const renderDeleteCell = <TData extends DataTableData>(m: NativeModel<TData>, rowIndex: number) => (
  <Table.Cell
    cellWidth={m.chrome.deleteCol}
    cellHeight={m.cellHeight}
    cellLocation="last"
    justifyContent="center">
    <DeleteRowButton
      disabled={m.disabled || m.data.length <= m.minRows}
      rowIndex={rowIndex}
      onDelete={m.handleDeleteRow}
    />
  </Table.Cell>
);

const renderRowCells = <TData extends DataTableData>(m: NativeModel<TData>, row: Row<TData>, rowIndex: number) => (
  <>
    {m.showRowNumbers && renderRowNumberCell(m, rowIndex)}
    {m.enableRowExpansion && renderExpandCell(m, row, rowIndex)}
    {renderDataCells(m, row, rowIndex)}
    {m.showDeleteRow && !m.readOnly && renderDeleteCell(m, rowIndex)}
  </>
);

const rowAriaLabel = (t: NativeModel<DataTableData>['t'], index: number): string =>
  withInterp(t('Row {{row}}', { row: index + 1 }), { row: index + 1 });

const renderRow = <TData extends DataTableData>(m: NativeModel<TData>, row: Row<TData>, index: number) => (
  <Table.Row
    {...tableRowStateProps({
      selected: row.getIsSelected(),
      zebraOn: m.tableZebraOn,
      index,
      pressable: m.rowPressActive,
    })}
    rowLocation="middle"
    // oxlint-disable-next-line react-doctor/no-array-index-as-key -- row.id leads the key; index kept so lint-only pass does not change remount behavior
    key={`${row.id}-${index}`}
    aria-rowindex={index + 1}
    aria-label={rowAriaLabel(m.t, index)}
    data-table-zebra={rowZebraAttr(m.tableZebraOn, index)}
    {...m.getRowPressProps(row, index)}
    {...rowIntentProps(row.original)}>
    {renderRowCells(m, row, index)}
  </Table.Row>
);

// ---- Body ----

const renderEmptyBody = <TData extends DataTableData>(m: NativeModel<TData>) => (
  <Table.Row>
    <Table.Cell>
      {m.queryInFlight ? null : (
        <EmptyState
          compact
          aria-live="polite"
          title={m.computed.hasActiveFilters ? m.t('No results found') : m.t('No data available')}
        />
      )}
    </Table.Cell>
  </Table.Row>
);

const renderVirtualBody = <TData extends DataTableData>(m: NativeModel<TData>) => {
  const { infinite, rowHeightPx, virtualizationHeight = 0 } = m;
  const loadMoreProps =
    infinite && !infinite.exhausted
      ? {
          onEndReached: infinite.loadMore,
          onEndReachedThreshold: (INFINITE_TRIGGER_ROWS * rowHeightPx) / virtualizationHeight,
        }
      : {};
  return (
    <View style={{ height: virtualizationHeight }}>
      <FlashList
        keyboardShouldPersistTaps="handled"
        ref={m.flashListRef}
        data={m.displayRows}
        drawDistance={rowHeightPx * m.virtualizationOverscan}
        keyExtractor={(row) => row.id}
        renderItem={({ item, index }) => renderRow(m, item, index)}
        {...loadMoreProps}
      />
    </View>
  );
};

const renderFlowRow = <TData extends DataTableData>(m: NativeModel<TData>, row: Row<TData>, index: number) => {
  const { renderSubComponent } = m;
  const showSubRow = m.enableRowExpansion && renderSubComponent !== undefined && row.getIsExpanded();
  const hasSubRows = (row.subRows?.length ?? 0) > 0;
  return (
    <React.Fragment key={row.id}>
      {renderRow(m, row, index)}
      {showSubRow && !hasSubRows && renderSubComponent !== undefined ? (
        <ExpandedSubRow
          key={`${row.id}-sub`}
          colSpan={m.table.getVisibleLeafColumns().length + m.extraColumnsBefore + m.extraColumnsAfter}>
          {renderSubComponent(row)}
        </ExpandedSubRow>
      ) : null}
    </React.Fragment>
  );
};

/** The body rows: the empty state, a FlashList window, or every row in flow. */
export const renderNativeGridBody = <TData extends DataTableData>(m: NativeModel<TData>) => {
  if (m.displayRows.length === 0) {
    return renderEmptyBody(m);
  }
  if (m.isVirtualized) {
    return renderVirtualBody(m);
  }
  return m.displayRows.map((row, index) => renderFlowRow(m, row, index));
};
