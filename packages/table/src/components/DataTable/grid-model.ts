/**
 * The values one DataTable render shares between its grid builders (header,
 * body, footer, row cells, view). The root assembles it once per render; the
 * builders only read it. Builders are plain functions rather than components
 * on purpose: the row counter below must advance in render order within one
 * pass, and the primitives inspect their direct children's element types.
 */

import type { useResolvedKnobs } from '@repo/theme';
import type { Cell, HeaderGroup, Row, Table } from '@tanstack/react-table';
import type React from 'react';
import type { TamaguiElement } from 'tamagui';

import type { useDataTableKeyboard } from '../../hooks/use-data-table-keyboard';
import type { DataTableData, SelectAllScope } from '../../types';
import type { DataTableColumnPinning } from '../DataTableColumnPinning';

import type { dataTableChrome } from './data-table-chrome';
import type { EdgeLocation } from './root-helpers';
import type { useDataTableRootChrome } from './use-data-table-root';
import type { ColumnDnd, StickyStyle, useColSizeProps } from './use-root-state';

type RootChrome = ReturnType<typeof useDataTableRootChrome>;

export type GridKnobProps = ReturnType<typeof useResolvedKnobs>['knobProps'];

export interface GridModel<TData extends DataTableData> {
  // ---- identity + i18n
  t: RootChrome['t'];
  resolvedAriaLabel: string;

  // ---- table + rows
  table: Table<TData>;
  headerGroups: HeaderGroup<TData>[];
  footerGroups: HeaderGroup<TData>[];
  hasFooter: boolean;
  displayRows: Row<TData>[];
  /** Row count of the unrevealed-aware row model (infinite tail visibility). */
  tableRowCount: number;
  /** Rows currently held in the data prop (the standalone delete button's min-rows check). */
  dataLength: number;
  hasActiveFilters: boolean;
  totalPages: number;
  pageSize: number;
  /** Advances once per painted row; reset at the top of every render. */
  rowCounter: { current: number };
  rowLocationFor: (rowIndex: number) => EdgeLocation;

  // ---- feature flags
  enableRowSelection: boolean;
  enableRowExpansion: boolean;
  enableFiltering: boolean;
  enableColumnPinning: boolean;
  enableColumnResizing: boolean;
  enableGrouping: boolean;
  enableKeyboardNavigation: boolean;
  showRowNumbers: boolean;
  showDeleteRow: boolean;
  readOnly: boolean;
  disabled: boolean;
  renderSubComponent: ((row: Row<TData>) => React.ReactNode) | undefined;

  // ---- sizing + chrome
  chrome: ReturnType<typeof dataTableChrome>;
  knobProps: GridKnobProps;
  cellHeight: '$3' | '$4' | '$5';
  selectionColWidth: number;
  isCompact: boolean;
  hasToolbar: boolean;
  extraColumnsBefore: number;
  extraColumnsAfter: number;
  /** Visible leaf columns plus the chrome columns (a full-width cell's colSpan). */
  fullColSpan: number;

  // ---- select all
  selectAllScope: SelectAllScope;
  selectAllChecked: boolean;
  selectAllIndeterminate: boolean;
  toggleSelectAll: () => void;

  // ---- column geometry + interaction
  isFlexLayout: boolean;
  displayMode: 'flex' | 'table';
  hScroll: boolean;
  clipBodyCells: boolean;
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- spreadable host-prop bag: its keys are the underlying Tamagui element's props
  cellFlexProps: Record<string, unknown>;
  getColSizeProps: ReturnType<typeof useColSizeProps>;
  getStickyStyle: (columnId: string) => StickyStyle;
  dnd: ColumnDnd | null;
  pinning: ReturnType<typeof DataTableColumnPinning<TData>> | null;

  // ---- keyboard + row press
  keyboardNav: ReturnType<typeof useDataTableKeyboard>;
  focusedColIndex: number;
  excelCellNav: boolean;
  rowPressActive: boolean;
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- spreadable host-prop bag: its keys are the underlying Tamagui element's props
  getRowPressProps: (row: Row<TData>, rowIndex: number, variant?: 'row' | 'card') => Record<string, unknown>;
  deriveSelectRowLabel: (row: Row<TData>, rowIndex: number) => string;

  // ---- cells
  renderCellContent: (cell: Cell<TData, unknown>, rowIndex: number, rowData: TData) => React.ReactNode;
  renderRowContent: (row: Row<TData>, rowIndex: number, isLastRow: boolean, cellElement?: 'div') => React.ReactNode;
  handleDeleteRow: (rowIndex: number) => void;
  minRows: number;
  ExpandCaretIcon: React.ComponentType<{ size?: number; style?: React.CSSProperties }>;
  expandedCaretRotation: string;

  // ---- virtualization + infinite + body fade
  isVirtualized: boolean;
  virtualItems: { index: number; start: number; size: number; key: React.Key }[];
  totalSize: number;
  bodyScrollRef: React.RefObject<HTMLDivElement | null>;
  virtualizationHeight: number | undefined;
  hasInfiniteTail: boolean;
  rowHeightPx: number;
  tableZebraOn: boolean;
  tableBodyRef: React.RefObject<HTMLElement | null>;
  bodyClipped: boolean;
  isRefetching: boolean;
  sentinelRef: React.RefObject<TamaguiElement | null>;
}
