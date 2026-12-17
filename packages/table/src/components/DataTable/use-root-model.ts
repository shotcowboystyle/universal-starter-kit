/**
 * The three state bundles behind the web DataTable root: layout (chrome,
 * sizing, flex geometry), rows (table state, display rows, selection,
 * virtualization), and interaction (sizing props, pinning, press, keyboard,
 * cell editing). Each bundle is a hook reading the root's props, so the root
 * itself only assembles them.
 */

import { useFormField } from '@repo/forms';
import type { HeaderGroup } from '@tanstack/react-table';
import { useMemo, useRef } from 'react';
import { isWeb } from 'tamagui';

import { useDragScroll } from '../../hooks/use-drag-scroll';
import { warnColumnWidthIgnored } from '../../shared/dev-warn';
import type { DataTableColumn, DataTableData, DataTableProps, SelectAllScope } from '../../types';
import { mapFieldToFilterType } from '../../utils/filter-fields';
import { DataTableColumnPinning } from '../DataTableColumnPinning';

import type { DataTableRootProps } from './DataTableRoot';
import { useRenderCellContent } from './grid-row-cells';
import { CELL_HEIGHT_BY_SIZE, edgeLocation, headerText, resolveSizeFromToken } from './root-helpers';
import { useDataTableRootChrome, useDataTableRootTable, useDisplayRows, useExpandCaret } from './use-data-table-root';
import { useDataTableRowActions } from './use-data-table-row-actions';
import {
  useBodyClipped,
  useCellFlexProps,
  useColSizeProps,
  useColumnDnd,
  useGridKeyboard,
  useRowLabels,
  useRowPress,
  useSelectAll,
  useStickyStyle,
  useVirtualRows,
} from './use-root-state';

// ---- Layout ----

interface RootLayoutInput {
  size: DataTableProps['size'];
  compact: boolean;
  selectAllScope: SelectAllScope | undefined;
  columnLayout: string;
  enableColumnPinning: boolean;
  sizeToken: string;
  selectAllScopeKnob: string | undefined;
  bulkBarPlacementKnob: string | undefined;
}

/** Size, scope, and flex-layout decisions the root derives from its props and the resolved knobs. */
const resolveRootLayout = (input: RootLayoutInput) => {
  const resolvedSize = input.size ?? resolveSizeFromToken(input.sizeToken);
  const isFlexLayout = input.columnLayout !== 'auto';
  return {
    resolvedSize,
    cellHeight: CELL_HEIGHT_BY_SIZE[resolvedSize],
    isCompact: resolvedSize === 'sm' || input.compact,
    // House selectAllScope knob (DG-TBL-03): prop overrides knob; default page.
    selectAllScope: input.selectAllScope ?? (input.selectAllScopeKnob === 'filtered' ? 'filtered' : 'page'),
    bulkBarPlacement: input.bulkBarPlacementKnob === 'bottom' ? ('bottom' as const) : ('top' as const),
    isFlexLayout,
    displayMode: isFlexLayout ? ('flex' as const) : ('table' as const),
    // Column pinning shares the scroll layout's horizontal geometry: the
    // content View is the ONE horizontal scrollport (header + body + footer
    // rows all ride inside it) and the Table floors at max-content so rows
    // never overflow their own boxes. Sticky resolves against the NEAREST
    // scroll container, so with pinning the Table (overflow:hidden base) and
    // Table.Body (overflowY:auto flex variant, which computes overflow-x:auto)
    // must be overridden to overflow:visible — otherwise the body scrolls on
    // its own while the header stays put and pinned cells stick to the wrong
    // scrollport (the LTR pinning breakage).
    hScroll: isWeb && isFlexLayout && (input.columnLayout === 'scroll' || input.enableColumnPinning),
  };
};

export const useRootLayout = <TData extends DataTableData>(rootProps: DataTableRootProps<TData>) => {
  const {
    layout = 'auto',
    compact = false,
    accent,
    error,
    warning,
    success,
    size,
    selectAllScope,
    columnLayout = 'equal',
    enableColumnPinning = false,
    enableColumnResizing = false,
    columns,
  } = rootProps;

  warnColumnWidthIgnored({ columnLayout, enableColumnResizing, columns });
  const chromeState = useDataTableRootChrome({ layout, compact, accent, error, warning, success });
  const { knobProps, chrome } = chromeState;
  const resolved = resolveRootLayout({
    size,
    compact,
    selectAllScope,
    columnLayout,
    enableColumnPinning,
    sizeToken: knobProps.sizeToken,
    selectAllScopeKnob: knobProps.selectAllScope,
    bulkBarPlacementKnob: knobProps.bulkBarPlacement,
  });

  return {
    ...chromeState,
    ...useExpandCaret(),
    ...resolved,
    rowHeightPx: chrome.rowPx,
    selectionColWidth: chrome.selectionCol,
    tableZebraOn: knobProps.tableZebra === 'on',
  };
};

export type RootLayout<TData extends DataTableData> = ReturnType<typeof useRootLayout<TData>>;

// ---- Rows ----

/** True when any footer group carries a footer renderer. */
const hasFooterContent = <TData extends DataTableData>(footerGroups: HeaderGroup<TData>[]) =>
  footerGroups.some((group) => group.headers.some((header) => header.column.columnDef.footer != null));

/** Header/body/footer rows paint with one counter, reset each render, so aria-rowindex and edge radii follow paint order. */
const useRowCounter = (allRowsLength: number) => {
  const rowCounter = useRef(-1);
  // oxlint-disable-next-line react/refs -- the paint-order counter is reset each render by design; rows increment it while painting
  rowCounter.current = -1;
  const rowLocationFor = (rowIndex: number) => edgeLocation(rowIndex === 0, rowIndex === allRowsLength - 1);
  return { rowCounter, rowLocationFor };
};

/** Columns offered by the card-layout filter builder (grid mode filters through ColumnHeaderFilter in the headers instead). */
const cardFilterColumnsOf = <TData extends DataTableData>(columns: DataTableColumn<TData>[]) =>
  columns.flatMap((col) => {
    if (col.enableColumnFilter === false) {
      return [];
    }
    const id = col.id !== undefined && col.id !== '' ? col.id : String(col.accessorKey ?? '');
    if (id === '') {
      return [];
    }
    return [{ id, label: headerText(col.header) ?? id, type: mapFieldToFilterType(col.field) }];
  });

export const useRootRows = <TData extends DataTableData>(
  rootProps: DataTableRootProps<TData>,
  layout: RootLayout<TData>,
) => {
  const {
    columns,
    enableRowSelection = false,
    enableRowExpansion = false,
    enableColumnOrdering = false,
    enableVirtualization = false,
    virtualizationHeight,
    virtualizationOverscan = 5,
    showRowNumbers = false,
    showDeleteRow = false,
    readOnly = false,
  } = rootProps;
  const { table, state, actions, computed } = useDataTableRootTable(rootProps);
  const { infinite } = computed;
  const selectAll = useSelectAll(table, enableRowSelection, layout.selectAllScope);
  const { headerGroups, tableRows, displayRows, queryInFlight } = useDisplayRows({ table, state, infinite });
  const footerGroups = table.getFooterGroups();
  const hasFooter = hasFooterContent(footerGroups);
  const rowCounter = useRowCounter(displayRows.length + headerGroups.length + (hasFooter ? footerGroups.length : 0));
  const virtual = useVirtualRows({
    enableVirtualization,
    virtualizationHeight,
    virtualizationOverscan,
    rowHeightPx: layout.rowHeightPx,
    displayRowCount: displayRows.length,
    tableRowCount: tableRows.length,
    infinite,
  });
  const dnd = useColumnDnd(table, enableColumnOrdering);
  const cardFilterColumns = useMemo(() => cardFilterColumnsOf(columns), [columns]);

  const extraColumnsBefore = Number(enableRowSelection) + Number(showRowNumbers) + Number(enableRowExpansion);
  const extraColumnsAfter = showDeleteRow && !readOnly ? 1 : 0;
  const fullColSpan = table.getVisibleLeafColumns().length + extraColumnsBefore + extraColumnsAfter;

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
    footerGroups,
    hasFooter,
    ...rowCounter,
    virtual,
    dnd,
    cardFilterColumns,
    extraColumnsBefore,
    extraColumnsAfter,
    fullColSpan,
  };
};

export type RootRows<TData extends DataTableData> = ReturnType<typeof useRootRows<TData>>;

// ---- Interaction ----

/** Column sizing, pinning, and sticky-offset helpers. */
const useRootGeometry = <TData extends DataTableData>(
  rootProps: DataTableRootProps<TData>,
  layout: RootLayout<TData>,
  rows: RootRows<TData>,
) => {
  const {
    enableColumnResizing = false,
    enableColumnPinning = false,
    maxPinnedColumns = 3,
    enableRowSelection = false,
    enableRowExpansion = false,
    columnLayout = 'equal',
    showRowNumbers = false,
    showDeleteRow = false,
    readOnly = false,
    disabled = false,
  } = rootProps;
  const { table } = rows;
  const getColSizeProps = useColSizeProps({ enableColumnResizing, columnLayout, enableColumnPinning });
  const cellFlexProps = useCellFlexProps(layout.isFlexLayout, columnLayout, enableColumnResizing);

  // DataTableColumnPinning is a hook-style helper (it calls useState/useMemo/
  // useCallback internally), so it must run unconditionally at the top level
  // of the component. Calling it inside useMemo crashed with "Should have a
  // queue. You are likely calling Hooks conditionally."
  // oxlint-disable-next-line react/capitalized-calls -- hook-style helper (see above); it must be called, not rendered
  const pinningHelpers = DataTableColumnPinning({ table, maxPinnedColumns, allowPinning: true, disabled });
  const getStickyStyle = useStickyStyle({
    table,
    enabled: enableColumnPinning,
    chrome: layout.chrome,
    selectionColWidth: layout.selectionColWidth,
    hasSelectionColumn: enableRowSelection,
    hasExpansionColumn: enableRowExpansion,
    hasRowNumberColumn: showRowNumbers,
    hasDeleteColumn: showDeleteRow && !readOnly,
  });
  return {
    getColSizeProps,
    cellFlexProps,
    pinning: enableColumnPinning ? pinningHelpers : null,
    getStickyStyle,
  };
};

/** Row labels, row press, and grid keyboard navigation. */
const useRootNavigation = <TData extends DataTableData>(
  rootProps: DataTableRootProps<TData>,
  layout: RootLayout<TData>,
  rows: RootRows<TData>,
) => {
  const {
    onRowPress,
    rowLabel,
    enableKeyboardNavigation = false,
    enableRowExpansion = false,
    virtualizationHeight,
    disabled = false,
  } = rootProps;
  const { table, displayRows, virtual } = rows;
  const { deriveRowLabel, deriveSelectRowLabel } = useRowLabels(rowLabel, layout.t);
  const { rowPressActive, getRowPressProps } = useRowPress({
    onRowPress,
    disabled,
    rowCount: displayRows.length,
    isSSR: typeof window === 'undefined',
    deriveRowLabel,
  });
  const keyboard = useGridKeyboard({
    table,
    enableKeyboardNavigation,
    disabled,
    rowPressActive,
    gridColCount: Math.max(rows.fullColSpan, 1),
    viewportHeight: virtualizationHeight ?? 400,
    enableRowExpansion,
    onScrollToRow: virtual.isVirtualized ? virtual.scrollToIndex : undefined,
  });
  return { deriveSelectRowLabel, rowPressActive, getRowPressProps, ...keyboard };
};

/** Form mode, row actions, cell rendering, and the scroll/clip refs. */
const useRootEditing = <TData extends DataTableData>(
  rootProps: DataTableRootProps<TData>,
  layout: RootLayout<TData>,
  rows: RootRows<TData>,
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
  const isSSR = typeof window === 'undefined';
  const { resolvedForm } = useFormField({ form: formProp });
  const isFormMode = name !== undefined && name !== '' && Boolean(resolvedForm);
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
  const renderCellContent = useRenderCellContent<TData>({
    handleCellChange,
    readOnly,
    disabled,
    knobProps: layout.knobProps,
    isCompact: layout.isCompact,
  });

  // Hooks of the rendered tree live here, once per render, in every mode.
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { tableBodyRef, bodyClipped } = useBodyClipped(isWeb && !isSSR && !layout.showCards, rows.displayRows.length);
  // Enable drag-to-scroll in the horizontal-overflow modes (scroll layout
  // and column pinning share the content-View scrollport).
  useDragScroll(scrollContainerRef, layout.hScroll && !isSSR);

  return {
    resolvedForm,
    isFormMode,
    handleAddRow,
    handleDeleteRow,
    renderCellContent,
    scrollContainerRef,
    tableBodyRef,
    bodyClipped,
  };
};

export const useRootInteraction = <TData extends DataTableData>(
  rootProps: DataTableRootProps<TData>,
  layout: RootLayout<TData>,
  rows: RootRows<TData>,
) => ({
  ...useRootGeometry(rootProps, layout, rows),
  ...useRootNavigation(rootProps, layout, rows),
  ...useRootEditing(rootProps, layout, rows),
});

export type RootInteraction<TData extends DataTableData> = ReturnType<typeof useRootInteraction<TData>>;
