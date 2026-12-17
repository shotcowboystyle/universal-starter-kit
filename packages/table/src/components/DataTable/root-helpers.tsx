/** Pure helpers shared by the DataTable root and its grid builders. */

import type { ColumnDef } from '@tanstack/react-table';
import { isWeb } from 'tamagui';

import type { DataTableColumn, DataTableField } from '../../types';
import { getDefaultColumnAlign } from '../../utils/column-align';

/** Returns the field type for a column, defaulting to "input" */
export const getColumnField = (column: DataTableColumn): DataTableField => column.field ?? 'input';

/** Resolve DG-TBL-01 column alignment for a column def. */
export const resolveColumnAlign = (column: DataTableColumn) =>
  getDefaultColumnAlign({
    id: column.id,
    align: column.align,
    field: getColumnField(column),
    fieldProps: column.fieldProps,
    meta: column.meta,
  });

/** A TanStack column def of this table, as the DataTableColumn it was built from. */
export const asDataTableColumn = <T,>(columnDef: ColumnDef<T>): DataTableColumn =>
  // SAFETY: DataTableRoot builds every TanStack column from its DataTableColumn `columns` prop
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the SAFETY note above
  columnDef as DataTableColumn;

/** A column header when it is plain text (it may also be a render function). */
export const headerText = <T,>(header: ColumnDef<T>['header']): string | undefined =>
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- header is a string-or-renderer union; typeof selects the text arm
  typeof header === 'string' ? header : undefined;

export const resolveSizeFromToken = (sizeToken: string): 'sm' | 'md' | 'lg' => {
  if (sizeToken === '$3') {
    return 'sm';
  }
  if (sizeToken === '$5') {
    return 'lg';
  }
  return 'md';
};

export const CELL_HEIGHT_BY_SIZE = { sm: '$3', md: '$4', lg: '$5' } as const;

export type EdgeLocation = 'first' | 'middle' | 'last';

export const edgeLocation = (isFirst: boolean, isLast: boolean): EdgeLocation => {
  if (isFirst) {
    return 'first';
  }
  return isLast ? 'last' : 'middle';
};

const ARIA_SORT = { asc: 'ascending', desc: 'descending' } as const;

export const ariaSortFor = (isSortable: boolean, direction: false | 'asc' | 'desc') => {
  const sort = direction === false ? 'none' : ARIA_SORT[direction];
  return isSortable ? sort : undefined;
};

export const CURSOR_POINTER = 'pointer';
export const CURSOR_NOT_ALLOWED = 'not-allowed';
const PINNED_CELL_BACKGROUND = 'var(--color2)';

/** Web-only sticky `style` for a pinned column's cell (no-op off web or when unpinned). */
export const pinnedCellProps = (stickyStyle: { insetInlineStart?: number; insetInlineEnd?: number } | null) =>
  isWeb && stickyStyle
    ? {
        style: {
          position: 'sticky' as const,
          ...('insetInlineStart' in stickyStyle && {
            insetInlineStart: stickyStyle.insetInlineStart,
          }),
          ...('insetInlineEnd' in stickyStyle && {
            insetInlineEnd: stickyStyle.insetInlineEnd,
          }),
          zIndex: 2,
          backgroundColor: PINNED_CELL_BACKGROUND,
        },
      }
    : {};
