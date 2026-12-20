/**
 * Behavior hooks of the web DataTable root: selection, column drag-and-drop,
 * row press, virtualization + infinite load-more, sizing, pinning geometry,
 * grid keyboard, and the body clip fade. Each owns one slice of state so the
 * root only wires them together.
 */

import type { Row, Table } from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isWeb } from 'tamagui';
import type { TamaguiElement } from 'tamagui';

import { useDataTableKeyboard } from '../../hooks/use-data-table-keyboard';
import type { DataTableData, SelectAllScope } from '../../types';
import { focusVisibleRingProps } from '../../utils/focus-visible-ring';
import { INFINITE_TRIGGER_ROWS } from '../../utils/pagination-defaults';
import { ROW_PRESS_SELECTOR, handleRowPressKeyDown, shouldIgnoreRowPress } from '../../utils/row-press';
import { withInterp } from '../../utils/with-interp';

import type { dataTableChrome } from './data-table-chrome';
import { CURSOR_POINTER } from './root-helpers';

// ---- Selection ----

const selectionState = <TData>(table: Table<TData>, scope: SelectAllScope) =>
  scope === 'filtered'
    ? { all: table.getIsAllRowsSelected(), some: table.getIsSomeRowsSelected() }
    : { all: table.getIsAllPageRowsSelected(), some: table.getIsSomePageRowsSelected() };

/** Header select-all state for the scope (page rows or every filtered row). */
export const useSelectAll = <TData>(table: Table<TData>, enableRowSelection: boolean, scope: SelectAllScope) => {
  const { all, some } = enableRowSelection ? selectionState(table, scope) : { all: false, some: false };

  const toggleSelectAll = useCallback(() => {
    if (scope === 'filtered') {
      table.toggleAllRowsSelected();
    } else {
      table.toggleAllPageRowsSelected();
    }
  }, [scope, table]);

  return { selectAllChecked: all, selectAllIndeterminate: some && !all, toggleSelectAll };
};

// ---- Column drag-and-drop (web only) ----

const COLUMN_DRAG_MIME = 'application/x-table-column-id';

/**
 * The column order after dropping `dragged` onto `target`: the dragged column
 * takes the target's slot. Null when the drop changes nothing (no payload,
 * same column, or a column the order does not know).
 */
export const reorderColumns = (
  dragged: string | undefined,
  target: string,
  stateOrder: string[],
  leafIds: string[],
): string[] | null => {
  if (dragged === undefined || dragged === '' || dragged === target) {
    return null;
  }
  const current = stateOrder.length > 0 ? stateOrder : leafIds;
  const from = current.indexOf(dragged);
  const to = current.indexOf(target);
  if (from === -1 || to === -1) {
    return null;
  }
  const next = [...current];
  next.splice(from, 1);
  next.splice(to, 0, dragged);
  return next;
};

type ColumnDragEvent = React.DragEvent<HTMLElement>;

/**
 * HTML5 column drag-and-drop. Reorder swaps the dragged column and the
 * drop-target column in `table.getState().columnOrder`. Native gets no DnD UI
 * for now — apps can call `table.setColumnOrder(...)` directly.
 */
export const useColumnDnd = <TData>(table: Table<TData>, enableColumnOrdering: boolean) =>
  useMemo(() => {
    if (!enableColumnOrdering || !isWeb) {
      return null;
    }
    return {
      onDragStart: (e: ColumnDragEvent, columnId: string) => {
        e.dataTransfer?.setData(COLUMN_DRAG_MIME, columnId);
        // oxlint-disable-next-line typescript/strict-boolean-expressions -- synthetic and jsdom drag events can carry no dataTransfer despite the DOM typing
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
        }
      },
      onDragOver: (e: ColumnDragEvent) => {
        e.preventDefault();
        // oxlint-disable-next-line typescript/strict-boolean-expressions -- synthetic and jsdom drag events can carry no dataTransfer despite the DOM typing
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = 'move';
        }
      },
      onDrop: (e: ColumnDragEvent, targetColumnId: string) => {
        e.preventDefault();
        const next = reorderColumns(
          e.dataTransfer?.getData(COLUMN_DRAG_MIME),
          targetColumnId,
          table.getState().columnOrder,
          table.getAllLeafColumns().map((c) => c.id),
        );
        if (next) {
          table.setColumnOrder(next);
        }
      },
    };
  }, [enableColumnOrdering, table]);

export type ColumnDnd = NonNullable<ReturnType<typeof useColumnDnd>>;

// ---- Row press (onRowPress): the ROW is one pressable unit ----

// oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- i18n interpolation options carry arbitrary values by design
type Translate = (key: string, options?: Record<string, unknown>) => string;

/** The first visible cell's value, or undefined when the accessor throws. */
// oxlint-disable-next-line anti-slop/no-unknown-returns -- cell values are arbitrary consumer data; identityText parses them at the boundary
const readFirstCellValue = <TData>(row: Row<TData>): unknown => {
  try {
    return row.getVisibleCells()[0]?.getValue();
  } catch {
    // Safe to continue: a throwing accessor leaves the value undefined (no identity)
    return undefined;
  }
};

/** Text identity of a cell value: a non-empty string or a number. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- cell values are arbitrary consumer row data; this is the parse boundary
const identityText = (value: unknown): string | undefined =>
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- cell values are arbitrary consumer row data; typeof is the parse
  (typeof value === 'string' && value.length > 0) || typeof value === 'number' ? String(value) : undefined;

/**
 * Row identity for accessible names (DG-A11Y-06): consumer accessor → first
 * visible column's cell value → undefined (caller picks its own positional
 * fallback). Shared by the row-press label and the selection checkbox name so
 * "which row is this control for" reads the same everywhere.
 */
export const useRowLabels = <TData extends DataTableData>(
  rowLabel: ((row: TData) => string | undefined) | undefined,
  t: Translate,
) => {
  const deriveRowIdentity = useCallback(
    (row: Row<TData>): string | undefined => {
      const fromAccessor = rowLabel?.(row.original);
      if (fromAccessor !== undefined && fromAccessor !== '') {
        return fromAccessor;
      }
      return identityText(readFirstCellValue(row));
    },
    [rowLabel],
  );

  // Accessible name per pressable row: identity, else positional "Row {{row}}".
  const deriveRowLabel = useCallback(
    (row: Row<TData>, rowIndex: number): string =>
      deriveRowIdentity(row) ?? withInterp(t('Row {{row}}', { row: rowIndex + 1 }), { row: rowIndex + 1 }),
    [deriveRowIdentity, t],
  );

  // Selection-toggle name: row identity beats a bare index ("Select row
  // Bulbasaur", falling back to "Select row 3") so AT and automation can
  // target a specific row's checkbox by name.
  const deriveSelectRowLabel = useCallback(
    (row: Row<TData>, rowIndex: number): string => {
      const identity = deriveRowIdentity(row) ?? String(rowIndex + 1);
      return withInterp(t('Select row {{row}}', { row: identity }), { row: identity });
    },
    [deriveRowIdentity, t],
  );

  return { deriveRowLabel, deriveSelectRowLabel };
};

interface RovingState {
  anchor: number;
  hasFocus: boolean;
  setAnchor: (index: number) => void;
  setHasFocus: (hasFocus: boolean) => void;
}

/**
 * LC-49 roving anchor: the row set exposes exactly one tab stop — the focused
 * row while focus is inside the set, else the first row.
 */
const useRovingAnchor = (rowCount: number) => {
  const [anchor, setAnchor] = useState(0);
  const [hasFocus, setHasFocus] = useState(false);
  const effectiveAnchor = Math.min(anchor, Math.max(rowCount - 1, 0));
  return { anchor: effectiveAnchor, hasFocus, setAnchor, setHasFocus } satisfies RovingState;
};

/** Web-only focus + keyboard props of a pressable row (native/SSR rows omit them entirely). */
const rowPressWebProps = (roving: RovingState, rowIndex: number, activate: () => void) => ({
  tabIndex: rowIndex === roving.anchor ? 0 : -1,
  ...focusVisibleRingProps({ outlineOffset: -2 }),
  'data-row-press': 'true',
  'data-row-keyboard-focus': rowIndex === roving.anchor && roving.hasFocus ? 'true' : 'false',
  onFocus: (e: React.FocusEvent) => {
    // Only a focused ROW moves the anchor; focus on an inner
    // control (own tab stop) leaves the roving state alone.
    if (e.target === e.currentTarget) {
      roving.setAnchor(rowIndex);
      roving.setHasFocus(true);
    }
  },
  onBlur: (e: React.FocusEvent) => {
    const next = e.relatedTarget;
    if (!(next instanceof Element) || !next.closest(ROW_PRESS_SELECTOR)) {
      roving.setAnchor(0);
      roving.setHasFocus(false);
    }
  },
  onKeyDown: (e: React.KeyboardEvent) => {
    handleRowPressKeyDown(e, activate);
  },
});

type RowPressEvent = { defaultPrevented?: boolean; target?: unknown; nativeEvent?: { target?: unknown } } | undefined;

interface RowPressOptions<TData extends DataTableData> {
  onRowPress: ((row: TData, rowIndex: number) => void) | undefined;
  disabled: boolean;
  rowCount: number;
  isSSR: boolean;
  deriveRowLabel: (row: Row<TData>, rowIndex: number) => string;
}

/**
 * Press/keyboard/AT props for one pressable row (grid `<tr>`, virtualized row
 * host, or mobile card). Spread LAST so the roving tabIndex overrides the
 * static -1 the grid row carries otherwise.
 *
 * - Pointer: activation skips presses originating on inner interactive
 *   elements (isInteractiveInnerTarget — the stopPropagation contract's
 *   defensive arm).
 * - Keyboard (LC-50): Enter AND Space each synthesize exactly one activation
 *   (repeat + defaultPrevented guarded); arrows/Home/End rove within the row
 *   set; Shift+Tab exits (no key trap).
 */
export const useRowPress = <TData extends DataTableData>({
  onRowPress,
  disabled,
  rowCount,
  isSSR,
  deriveRowLabel,
}: RowPressOptions<TData>) => {
  const rowPressActive = Boolean(onRowPress) && !disabled;
  const roving = useRovingAnchor(rowCount);
  const { anchor, hasFocus, setAnchor, setHasFocus } = roving;

  const activateRowPress = useCallback(
    (row: Row<TData>, rowIndex: number) => {
      onRowPress?.(row.original, rowIndex);
    },
    [onRowPress],
  );

  const getRowPressProps = useCallback(
    (row: Row<TData>, rowIndex: number, variant: 'row' | 'card' = 'row') => {
      if (!rowPressActive) {
        return {};
      }
      const activate = () => {
        activateRowPress(row, rowIndex);
      };
      return {
        'aria-label': deriveRowLabel(row, rowIndex),
        onPress: (event: RowPressEvent) => {
          if (!shouldIgnoreRowPress(event)) {
            activate();
          }
        },
        cursor: CURSOR_POINTER,
        // oxlint-disable-next-line anti-slop/no-conditional-empty-object-spread -- non-card rows must not carry a role key at all (the host keeps its own role)
        ...(variant === 'card' ? { role: 'button' as const } : {}),
        // oxlint-disable-next-line anti-slop/no-conditional-empty-object-spread -- native/SSR rows omit the web focus props entirely
        ...(isWeb && !isSSR ? rowPressWebProps({ anchor, hasFocus, setAnchor, setHasFocus }, rowIndex, activate) : {}),
      };
    },
    [rowPressActive, deriveRowLabel, activateRowPress, anchor, hasFocus, setAnchor, setHasFocus, isSSR],
  );

  return { rowPressActive, getRowPressProps };
};

// ---- Virtualization + infinite load-more ----

interface VirtualRowsOptions {
  enableVirtualization: boolean;
  virtualizationHeight: number | undefined;
  virtualizationOverscan: number;
  rowHeightPx: number;
  displayRowCount: number;
  tableRowCount: number;
  infinite: { exhausted: boolean; loadMore: () => void } | undefined;
}

/** Fires `loadMore` while the last rendered virtual row is within the trigger distance of the tail. */
const useVirtualLoadMore = (
  loadMoreRef: React.RefObject<(() => void) | undefined>,
  active: boolean,
  lastVirtualIndex: number,
  tableRowCount: number,
) => {
  useEffect(() => {
    if (active && lastVirtualIndex >= 0 && lastVirtualIndex >= tableRowCount - INFINITE_TRIGGER_ROWS) {
      loadMoreRef.current?.();
    }
  }, [loadMoreRef, active, lastVirtualIndex, tableRowCount]);
};

/**
 * Non-virtualized (grid or card list): IntersectionObserver sentinel below the
 * content. Re-observed on row-count changes so short pages keep loading while
 * the sentinel stays on screen.
 */
const useSentinelLoadMore = (
  loadMoreRef: React.RefObject<(() => void) | undefined>,
  wantsMore: boolean,
  tableRowCount: number,
  rowHeightPx: number,
) => {
  const sentinelRef = useRef<TamaguiElement | null>(null);
  useEffect(() => {
    const node = sentinelRef.current;
    // On web the sentinel View's host is a DOM element.
    if (!wantsMore || !isWeb || typeof IntersectionObserver === 'undefined' || !(node instanceof Element)) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the effect returns a cleanup on other paths; a bare return trips consistent-return
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            loadMoreRef.current?.();
          }
        }
      },
      { rootMargin: `${INFINITE_TRIGGER_ROWS * rowHeightPx}px` },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- tableRowCount re-observes the sentinel so short pages keep loading while it stays on screen
  }, [loadMoreRef, wantsMore, tableRowCount, rowHeightPx]);
  return sentinelRef;
};

/** Infinite append: virtual-tail trigger when virtualized, IntersectionObserver sentinel otherwise. */
const useInfiniteLoadMore = ({
  infinite,
  isVirtualized,
  lastVirtualIndex,
  tableRowCount,
  rowHeightPx,
}: {
  infinite: VirtualRowsOptions['infinite'];
  isVirtualized: boolean;
  lastVirtualIndex: number;
  tableRowCount: number;
  rowHeightPx: number;
}) => {
  // oxlint-disable-next-line unicorn/no-useless-undefined -- React 19's useRef requires an explicit initial value
  const loadMoreRef = useRef<(() => void) | undefined>(undefined);
  // oxlint-disable-next-line react/refs -- latest-value ref synced during render so the observer callback reads the current loadMore
  loadMoreRef.current = infinite?.loadMore;
  const wantsMore = infinite !== undefined && !infinite.exhausted;

  // Virtualized: append when the last rendered virtual row nears the tail
  // (standard TanStack Virtual infinite pattern — overscan gives lead time).
  useVirtualLoadMore(loadMoreRef, wantsMore && isVirtualized, lastVirtualIndex, tableRowCount);
  return useSentinelLoadMore(loadMoreRef, wantsMore && !isVirtualized, tableRowCount, rowHeightPx);
};

export const useVirtualRows = ({
  enableVirtualization,
  virtualizationHeight,
  virtualizationOverscan,
  rowHeightPx,
  displayRowCount,
  tableRowCount,
  infinite,
}: VirtualRowsOptions) => {
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  // isWeb, not window-presence: RN (Hermes) aliases a window global, but
  // react-virtual needs real DOM scroll elements — keep it inert on native.
  const isVirtualized = enableVirtualization && (virtualizationHeight ?? 0) > 0 && isWeb;

  // Infinite mode adds one tail row to the virtual count while more pages
  // exist: it renders the appending skeleton and extends the scroll range so
  // appended pages grow geometry instead of collapsing it.
  const hasInfiniteTail = Boolean(infinite && !infinite.exhausted && tableRowCount > 0);
  // oxlint-disable-next-line react/incompatible-library -- TanStack Virtual's functions are not memoizable; the virtualizer is consumed only for this render's items
  const virtualizer = useVirtualizer({
    count: displayRowCount + (hasInfiniteTail ? 1 : 0),
    getScrollElement: () => bodyScrollRef.current,
    estimateSize: () => rowHeightPx,
    overscan: virtualizationOverscan,
    enabled: isVirtualized,
  });

  const virtualItems = isVirtualized ? virtualizer.getVirtualItems() : [];
  const sentinelRef = useInfiniteLoadMore({
    infinite,
    isVirtualized,
    lastVirtualIndex: virtualItems.at(-1)?.index ?? -1,
    tableRowCount,
    rowHeightPx,
  });

  return {
    bodyScrollRef,
    isVirtualized,
    hasInfiniteTail,
    virtualItems,
    totalSize: isVirtualized ? virtualizer.getTotalSize() : 0,
    sentinelRef,
    scrollToIndex: (index: number) => {
      virtualizer.scrollToIndex(index, { align: 'auto' });
    },
  };
};

// ---- Column sizing + flex layout ----

interface ColSizeOptions {
  enableColumnResizing: boolean;
  columnLayout: string;
  enableColumnPinning: boolean;
}

// fallow-ignore-next-line unused-type -- must stay exported: useRootInteraction's emitted declarations name it (TS4023)
export interface SizedColumn {
  getSize: () => number;
  getIsPinned?: () => 'left' | 'right' | false;
  columnDef: { size?: number; minSize?: number; maxSize?: number };
}

/** A pinned column renders at exactly getSize(): min/max clamp the box under any flex resolution. */
const pinnedSizeProps = (size: number) => ({
  width: size,
  minWidth: size,
  maxWidth: size,
  flexGrow: 0,
  flexShrink: 0,
  flexBasis: 'auto' as const,
});

export const useColSizeProps = ({ enableColumnResizing, columnLayout, enableColumnPinning }: ColSizeOptions) =>
  useCallback(
    (col: SizedColumn) => {
      // A pinned column must render at exactly getSize(): getStickyStyle sums
      // getSize() of preceding pinned columns for the sticky inset, so a
      // flexed pinned column (equal layout) would drift every offset after
      // the first.
      if (enableColumnPinning && Boolean(col.getIsPinned?.())) {
        return pinnedSizeProps(col.getSize());
      }
      if (columnLayout === 'equal' && !enableColumnResizing) {
        return {};
      }
      // Scroll layout needs one concrete width per column (from the column
      // def, TanStack default otherwise) so independent flex rows stay
      // aligned while the table grows past its container.
      const hasExplicitSize = col.columnDef.size != null;
      return hasExplicitSize || enableColumnResizing || columnLayout === 'scroll' ? { width: col.getSize() } : {};
    },
    [enableColumnResizing, columnLayout, enableColumnPinning],
  );

const FIXED_BASIS_CELL = { flexGrow: 0, flexShrink: 0, flexBasis: 'auto' as const, minWidth: 0 };
const EQUAL_SHARE_CELL = { flex: 1, flexShrink: 1, flexGrow: 1, flexBasis: 0, minWidth: 0 };

/**
 * Flex cell props per layout. `flexBasis: auto`, not the `flex: 0` shorthand:
 * RN expands `flex: 0` to basis 0, which overrides per-column widths and
 * crushes every cell to the minWidth floor (contents then overflow and get
 * clipped) — the scroll and resizable layouts both need real column widths.
 */
export const useCellFlexProps = (isFlexLayout: boolean, columnLayout: string, enableColumnResizing: boolean) =>
  useMemo(() => {
    if (!isFlexLayout) {
      return {};
    }
    return columnLayout === 'scroll' || enableColumnResizing ? FIXED_BASIS_CELL : EQUAL_SHARE_CELL;
  }, [isFlexLayout, columnLayout, enableColumnResizing]);

// ---- Pinning geometry ----

type DataTableChromeMetrics = ReturnType<typeof dataTableChrome>;

interface StickyOptions<TData> {
  table: Table<TData>;
  enabled: boolean;
  chrome: DataTableChromeMetrics;
  selectionColWidth: number;
  /** Chrome columns before the data columns. */
  hasSelectionColumn: boolean;
  hasExpansionColumn: boolean;
  hasRowNumberColumn: boolean;
  /** The delete column after the data columns. */
  hasDeleteColumn: boolean;
}

const sumColumnSizes = <TData>(table: Table<TData>, ids: string[]) =>
  ids.reduce((total, id) => total + (table.getColumn(id)?.getSize() ?? 0), 0);

interface StickyChrome {
  leading: number;
  trailing: number;
}

/** Chrome width before (selection/expand/row-number) and after (delete) the data columns. */
type StickyChromeInput = Pick<
  StickyOptions<unknown>,
  'selectionColWidth' | 'hasSelectionColumn' | 'hasExpansionColumn' | 'hasRowNumberColumn' | 'hasDeleteColumn'
> & { chrome: Pick<DataTableChromeMetrics, 'expandCol' | 'rowNumberCol' | 'deleteCol'> };

const stickyChromeWidths = (options: StickyChromeInput): StickyChrome => {
  const { expandCol, rowNumberCol, deleteCol } = options.chrome;
  return {
    leading:
      (options.hasSelectionColumn ? options.selectionColWidth : 0) +
      (options.hasExpansionColumn ? expandCol : 0) +
      (options.hasRowNumberColumn ? rowNumberCol : 0),
    trailing: options.hasDeleteColumn ? deleteCol : 0,
  };
};

/** Logical inset (RTL backlog #2): TanStack's "left" bucket is the reading-start side, so the offset flips with direction. */
export const stickyInsets = <TData>(
  table: Table<TData>,
  columnId: string,
  chromeWidths: StickyChrome,
): { insetInlineStart: number } | { insetInlineEnd: number } | null => {
  const { left = [], right = [] } = table.getState().columnPinning ?? {};
  const leftIdx = left.indexOf(columnId);
  if (leftIdx !== -1) {
    return { insetInlineStart: sumColumnSizes(table, left.slice(0, leftIdx)) + chromeWidths.leading };
  }
  const rightIdx = right.indexOf(columnId);
  if (rightIdx !== -1) {
    return { insetInlineEnd: sumColumnSizes(table, right.slice(rightIdx + 1)) + chromeWidths.trailing };
  }
  return null;
};

const STICKY_BASE = { position: 'sticky' as const, zIndex: 2, backgroundColor: 'color2' };

/** Sticky offsets of a pinned column (null when it is not pinned), as logical insets so RTL flips them. */
export const useStickyStyle = <TData>({ table, enabled, ...rest }: StickyOptions<TData>) => {
  const { expandCol, rowNumberCol, deleteCol } = rest.chrome;
  const { selectionColWidth, hasSelectionColumn, hasExpansionColumn, hasRowNumberColumn, hasDeleteColumn } = rest;
  const chromeWidths = useMemo(
    () =>
      stickyChromeWidths({
        chrome: { expandCol, rowNumberCol, deleteCol },
        selectionColWidth,
        hasSelectionColumn,
        hasExpansionColumn,
        hasRowNumberColumn,
        hasDeleteColumn,
      }),
    [
      expandCol,
      rowNumberCol,
      deleteCol,
      selectionColWidth,
      hasSelectionColumn,
      hasExpansionColumn,
      hasRowNumberColumn,
      hasDeleteColumn,
    ],
  );
  return useCallback(
    (columnId: string) => {
      const insets = enabled ? stickyInsets(table, columnId, chromeWidths) : null;
      return insets && { ...STICKY_BASE, ...insets };
    },
    [enabled, table, chromeWidths],
  );
};

export type StickyStyle = ReturnType<ReturnType<typeof useStickyStyle>>;

// ---- Grid keyboard ----

interface GridKeyboardOptions<TData> {
  table: Table<TData>;
  enableKeyboardNavigation: boolean;
  disabled: boolean;
  rowPressActive: boolean;
  gridColCount: number;
  viewportHeight: number;
  enableRowExpansion: boolean;
  onScrollToRow: ((index: number) => void) | undefined;
}

/** Row navigation from the shared keyboard hook plus Excel-style ArrowLeft/Right cell focus. */
export const useGridKeyboard = <TData>({
  table,
  enableKeyboardNavigation,
  disabled,
  rowPressActive,
  gridColCount,
  viewportHeight,
  enableRowExpansion,
  onScrollToRow,
}: GridKeyboardOptions<TData>) => {
  const keyboardNav = useDataTableKeyboard({
    table,
    enabled: enableKeyboardNavigation && !disabled,
    viewportHeight,
    onScrollToRow,
    onRowActivate: enableRowExpansion
      ? (row) => {
          if (row.getCanExpand()) {
            row.toggleExpanded();
          }
        }
      : undefined,
  });
  const [focusedColIndex, setFocusedColIndex] = useState(0);
  const excelCellNav = enableKeyboardNavigation && !rowPressActive && !disabled;

  const handleGridKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (!enableKeyboardNavigation || disabled) {
        return;
      }
      if (excelCellNav && event.key === 'ArrowRight') {
        setFocusedColIndex((i) => Math.min(i + 1, gridColCount - 1));
      } else if (excelCellNav && event.key === 'ArrowLeft') {
        setFocusedColIndex((i) => Math.max(i - 1, 0));
      }
      keyboardNav.handleKeyDown(event);
    },
    [disabled, enableKeyboardNavigation, excelCellNav, gridColCount, keyboardNav],
  );

  return { keyboardNav, focusedColIndex, excelCellNav, handleGridKeyDown };
};

// ---- Body clip fade ----

/**
 * DF-12 / Axiom 6 HONEST STATE — a height-constrained body clips rows
 * silently: macOS overlay scrollbars paint nothing at rest, so the frame reads
 * "this is all the rows". Track whether rows are cut off below the fold and
 * paint a bottom fade until the user reaches the last row.
 */
export const useBodyClipped = (enabled: boolean, rowCount: number) => {
  const tableBodyRef = useRef<HTMLElement | null>(null);
  const [bodyClipped, setBodyClipped] = useState(false);
  useEffect(() => {
    const el = tableBodyRef.current;
    if (!enabled || !el) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the effect returns a cleanup on other paths; a bare return trips consistent-return
      return undefined;
    }
    const update = () => {
      setBodyClipped(el.scrollHeight - (el.scrollTop + el.clientHeight) > 1);
    };
    update();
    // oxlint-disable-next-line github/prefer-observers -- the fade tracks scroll position, not visibility; ResizeObserver below covers size changes
    el.addEventListener('scroll', update);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    ro?.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro?.disconnect();
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- re-measure the clip whenever the row count changes
  }, [rowCount]);
  return { tableBodyRef, bodyClipped };
};
