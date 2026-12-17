/** The DataTable grid body and footer: data rows, grouped rows, virtualized host, filler row, clip fade. */

import { Table } from '@repo/table-primitives';
import { EmptyState } from '@repo/ui';
import { flexRender } from '@tanstack/react-table';
import type { Header, Row } from '@tanstack/react-table';
import React from 'react';
import type { TamaguiElement } from 'tamagui';
import { Text, View, isWeb } from 'tamagui';

import type { DataTableData } from '../../types';
import { alignToFlex } from '../../utils/column-align';
import { withInterp } from '../../utils/with-interp';

import { rowIntentProps } from './data-table-chrome';
import { ExpandedSubRow } from './DataTableRowParts';
import { DataTableVirtualized } from './DataTableVirtualized';
import type { GridModel } from './grid-model';
import { asDataTableColumn, edgeLocation, pinnedCellProps, resolveColumnAlign } from './root-helpers';
import { tableRowStateProps } from './row-state-chrome';

const hasLeadingChrome = <TData extends DataTableData>(g: GridModel<TData>) =>
  g.enableRowSelection || g.showRowNumbers || g.enableRowExpansion;

// ---- Empty / virtualized ----

const renderEmptyRow = <TData extends DataTableData>(g: GridModel<TData>) => (
  <Table.Row>
    <Table.Cell>
      {g.isRefetching ? null : (
        <EmptyState
          compact
          aria-live="polite"
          title={g.hasActiveFilters ? g.t('No results found') : g.t('No data available')}
        />
      )}
    </Table.Cell>
  </Table.Row>
);

const renderVirtualizedRow = <TData extends DataTableData>(g: GridModel<TData>) => (
  <Table.Row role="presentation">
    <Table.Cell
      role="presentation"
      padding={0}
      // In the default flex displayMode colSpan is inert
      // and the context default gives cells a fixed token
      // width — the virtualized body must fill the row
      // explicitly or it collapses to that token. (In the
      // real-<table> displayMode the colSpan attribute
      // now genuinely spans.)
      cellWidth="auto"
      style={{
        display: 'block',
        overflow: 'hidden',
        width: '100%',
        minWidth: 0,
      }}
      {...{ colSpan: g.fullColSpan }}>
      <DataTableVirtualized
        virtualItems={g.virtualItems}
        totalSize={g.totalSize}
        bodyScrollRef={g.bodyScrollRef}
        virtualizationHeight={g.virtualizationHeight}
        tableRows={g.displayRows}
        headerGroups={g.headerGroups}
        showRowNumbers={g.showRowNumbers}
        enableRowExpansion={g.enableRowExpansion}
        showDeleteRow={g.showDeleteRow}
        readOnly={g.readOnly}
        enableKeyboardNavigation={g.enableKeyboardNavigation}
        keyboardNav={g.keyboardNav}
        getColSizeProps={g.getColSizeProps}
        renderRowContent={g.renderRowContent}
        extraColumnsBefore={g.extraColumnsBefore}
        extraColumnsAfter={g.extraColumnsAfter}
        table={g.table}
        hasInfiniteTail={g.hasInfiniteTail}
        rowHeightPx={g.rowHeightPx}
        tableZebraOn={g.tableZebraOn}
        {...(g.rowPressActive ? { getRowPressProps: g.getRowPressProps } : {})}
      />
    </Table.Cell>
  </Table.Row>
);

// ---- Data rows ----

/** The group's display value and how many rows it holds. */
const groupSummary = <TData extends DataTableData>(row: Row<TData>) => ({
  // oxlint-disable-next-line typescript/no-base-to-string -- grouping values are the grouped column's primitive cell values
  label: String(row.groupingValue ?? '—'),
  count: row.subRows?.length ?? 0,
});

/** Enter / Space toggle an expandable group header (keyboard/AT contract). */
const toggleOnActivationKey =
  <TData extends DataTableData>(row: Row<TData>) =>
  (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      row.toggleExpanded();
    }
  };

/**
 * Grouped row: a single header cell spanning all columns with expand toggle,
 * group label, and item count.
 */
const renderGroupedRow = <TData extends DataTableData>(g: GridModel<TData>, row: Row<TData>, rowIndex: number) => {
  const summary = groupSummary(row);
  return (
    <Table.Row
      key={row.id}
      backgroundColor="$color3"
      flexShrink={0}
      aria-rowindex={rowIndex}>
      <Table.Cell {...{ colSpan: g.fullColSpan }}>
        <View
          flexDirection="row"
          alignItems="center"
          gap="$2"
          paddingInlineStart={(row.depth ?? 0) * g.chrome.indent}
          cursor="pointer"
          onPress={() => {
            row.toggleExpanded();
          }}
          // Keyboard/AT contract: expandable group
          // header is a toggle button (Enter/Space).
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View is the cross-platform primitive (no native <button> on RN); role supplies the toggle semantics
          role="button"
          tabIndex={0}
          aria-expanded={row.getIsExpanded()}
          {...{ onKeyDown: toggleOnActivationKey(row) }}>
          <Text
            fontFamily="$mono"
            fontSize="$3">
            {row.getIsExpanded() ? '▼' : '▶'}
          </Text>
          <Text fontWeight="600">{summary.label}</Text>
          <Text
            color="$placeholderColor"
            fontSize="$2">
            ({summary.count})
          </Text>
        </View>
      </Table.Cell>
    </Table.Row>
  );
};

const zebraAttrFor = (zebraOn: boolean, index: number) => {
  if (!zebraOn) {
    return 'off';
  }
  return index % 2 === 0 ? 'even' : 'odd';
};

const renderMainRow = <TData extends DataTableData>(
  g: GridModel<TData>,
  row: Row<TData>,
  index: number,
  rowIndex: number,
) => (
  <Table.Row
    {...tableRowStateProps({
      selected: g.enableRowSelection && row.getIsSelected(),
      keyboardFocused: false,
      zebraOn: g.tableZebraOn,
      index,
      pressable: g.rowPressActive,
    })}
    {...{ animation: 'quick' }}
    flexShrink={0}
    rowLocation={g.rowLocationFor(rowIndex)}
    // oxlint-disable-next-line react-doctor/no-array-index-as-key -- held rows can repeat ids across a refetch; the index suffix keeps keys unique
    key={`${row.id}-${index}`}
    aria-rowindex={rowIndex}
    aria-label={withInterp(g.t('Row {{row}}', { row: index + 1 }), {
      row: index + 1,
    })}
    tabIndex={-1}
    {...{
      'data-table-zebra': zebraAttrFor(g.tableZebraOn, index),
    }}
    {...g.getRowPressProps(row, index)}
    {...rowIntentProps(row.original)}>
    {g.renderRowContent(row, index, index === g.displayRows.length - 1)}
  </Table.Row>
);

const renderDataRow = <TData extends DataTableData>(g: GridModel<TData>, row: Row<TData>, index: number) => {
  g.rowCounter.current += 1;
  const rowIndex = g.rowCounter.current;
  if (g.enableGrouping && row.getIsGrouped?.()) {
    return renderGroupedRow(g, row, rowIndex);
  }

  const showSubComponent = row.getIsExpanded() && (row.subRows?.length ?? 0) === 0;
  const subRow =
    g.enableRowExpansion && g.renderSubComponent && showSubComponent ? (
      <ExpandedSubRow
        key={`${row.id}-sub`}
        colSpan={g.fullColSpan}>
        {g.renderSubComponent(row)}
      </ExpandedSubRow>
    ) : null;

  return (
    <React.Fragment key={row.id}>
      {renderMainRow(g, row, index, rowIndex)}
      {subRow}
    </React.Fragment>
  );
};

/** Filler row — fills remaining space with background. */
const renderFillerRow = <TData extends DataTableData>(g: GridModel<TData>) => {
  const [firstGroup] = g.headerGroups;
  const headers = firstGroup?.headers;
  return (
    <Table.Row
      key="filler-row"
      aria-hidden={true}
      backgroundColor="$color1"
      flex={1}
      flexShrink={1}
      flexGrow={1}
      flexBasis={0}
      minHeight={0}>
      {g.enableRowSelection && (
        <Table.Cell
          cellWidth={g.selectionColWidth}
          cellLocation="first"
          padding={0}
          minHeight={0}
        />
      )}
      {g.showRowNumbers && (
        <Table.Cell
          cellWidth={g.chrome.rowNumberCol}
          cellLocation={g.enableRowSelection ? 'middle' : 'first'}
          padding={0}
          minHeight={0}
        />
      )}
      {g.enableRowExpansion && (
        <Table.Cell
          cellWidth={g.chrome.expandCol}
          cellLocation={g.enableRowSelection || g.showRowNumbers ? 'middle' : 'first'}
          padding={0}
          minHeight={0}
        />
      )}
      {headers?.map((header: Header<TData, unknown>, headerIndex: number) => {
        const isFirst = headerIndex === 0 && !hasLeadingChrome(g);
        const isLast = headerIndex === headers.length - 1 && !(g.showDeleteRow && !g.readOnly);
        return (
          <Table.Cell
            key={header.id}
            {...g.cellFlexProps}
            {...g.getColSizeProps(header.column)}
            cellLocation={edgeLocation(isFirst, isLast)}
            padding={0}
            minHeight={0}
          />
        );
      })}
      {g.showDeleteRow && !g.readOnly && (
        <Table.Cell
          cellWidth={g.chrome.deleteCol}
          cellLocation="last"
          padding={0}
          minHeight={0}
        />
      )}
    </Table.Row>
  );
};

/**
 * DF-12 / Axiom 6: clipped-viewport affordance — rows are cut off below the
 * fold, so the frame says so with a bottom fade that clears once the last row
 * is reached. Sticky inside the scroll container; zero layout cost (a
 * zero-height row whose cell paints the fade upward over the last visible
 * row). Rendered as a Table.Row and a <td>: a <div> is not a valid child of
 * the real <tbody> or <tr> (SSR parsers foster-parent it out of the table).
 * Only reachable in the flex displayMode (bodyClipped needs a scrollable
 * body), where the row renders display:flex like the old View.
 */
const renderClipFade = () => (
  <Table.Row
    aria-hidden={true}
    role="presentation"
    position="sticky"
    bottom={0}
    height={0}
    flexShrink={0}
    zIndex={2}
    pointerEvents="none"
    {...{ 'data-table-clip-affordance': 'true' }}>
    <View
      {...{ render: 'td' }}
      position="absolute"
      left={0}
      right={0}
      bottom={0}
      height={28}
      style={{
        background: 'linear-gradient(to bottom, rgba(0,0,0,0), var(--background))',
      }}
    />
  </Table.Row>
);

/** The body's rows: the empty state, the virtualized host, or the data rows plus the filler. */
const renderBodyContent = <TData extends DataTableData>(g: GridModel<TData>) => {
  if (g.displayRows.length === 0) {
    return renderEmptyRow(g);
  }
  if (g.isVirtualized) {
    return renderVirtualizedRow(g);
  }
  return (
    <>
      {g.displayRows.map((row, index) => renderDataRow(g, row, index))}
      {g.isFlexLayout && renderFillerRow(g)}
    </>
  );
};

export const renderTableBody = <TData extends DataTableData>(g: GridModel<TData>) => (
  <Table.Body
    // Virtualized mode hosts a div rowgroup (DataTableVirtualized)
    // inside a tbody>tr>td bridge; presentation-ing the bridge
    // keeps the AT grid tree clean: table > rowgroup(thead) +
    // rowgroup(virtual rows) with no cell-wrapping-rowgroup
    // noise. aria-label is prohibited on presentation roles.
    role={g.isVirtualized ? 'presentation' : 'rowgroup'}
    aria-label={g.isVirtualized ? undefined : g.t('Table data')}
    // Pinning: the flex-variant overflowY:auto computes
    // overflow-x:auto, making the body its own horizontal
    // scroller — headers (outside it) then never move with
    // the columns. Visible keeps the sticky chain clean so
    // the content View is the one scrollport.
    {...(g.hScroll && g.enableColumnPinning ? { overflowY: 'visible' as const, overflowX: 'visible' as const } : {})}
    ref={(node: TamaguiElement | null) => {
      // On web the body's host is a DOM element.
      g.tableBodyRef.current = node instanceof HTMLElement ? node : null;
    }}>
    {renderBodyContent(g)}
    {isWeb && g.bodyClipped && renderClipFade()}
  </Table.Body>
);

// ---- Footer ----

const renderFooterCell = <TData extends DataTableData>(g: GridModel<TData>, header: Header<TData, unknown>) => {
  const columnAlign = resolveColumnAlign({
    ...asDataTableColumn(header.column.columnDef),
    id: header.column.id,
  });
  return (
    <Table.Cell
      key={header.id}
      {...g.cellFlexProps}
      {...g.getColSizeProps(header.column)}
      {...pinnedCellProps(g.getStickyStyle(header.column.id))}
      justifyContent={alignToFlex(columnAlign)}
      data-align={columnAlign}>
      {header.isPlaceholder ? null : (
        <View
          width="100%"
          minWidth={0}
          flexDirection="row"
          alignItems="center"
          justifyContent={alignToFlex(columnAlign)}
          data-cell-align={columnAlign}
          style={isWeb ? { textAlign: columnAlign } : undefined}>
          {flexRender(header.column.columnDef.footer, header.getContext())}
        </View>
      )}
    </Table.Cell>
  );
};

export const renderTableFoot = <TData extends DataTableData>(g: GridModel<TData>) => (
  <Table.Foot>
    {g.footerGroups.map((footerGroup) => (
      <Table.Row key={footerGroup.id}>
        {g.enableRowSelection && (
          <Table.Cell
            cellWidth={g.selectionColWidth}
            cellHeight={g.cellHeight}
            cellLocation="first"
          />
        )}
        {g.showRowNumbers && (
          <Table.Cell
            cellWidth={g.chrome.rowNumberCol}
            cellHeight={g.cellHeight}
            cellLocation={g.enableRowSelection ? 'middle' : 'first'}
          />
        )}
        {g.enableRowExpansion && (
          <Table.Cell
            cellWidth={g.chrome.expandCol}
            cellHeight={g.cellHeight}
            cellLocation={g.enableRowSelection || g.showRowNumbers ? 'middle' : 'first'}
          />
        )}
        {footerGroup.headers.map((header) => renderFooterCell(g, header))}
        {g.showDeleteRow && !g.readOnly && (
          <Table.Cell
            cellWidth={g.chrome.deleteCol}
            cellHeight={g.cellHeight}
            cellLocation="last"
          />
        )}
      </Table.Row>
    ))}
  </Table.Foot>
);
