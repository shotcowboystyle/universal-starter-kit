/**
 * useTableKeyboard - keyboard navigation for table rows.
 *
 * Same row navigation as `useDataTableKeyboard` (ArrowDown, ArrowUp, Home,
 * End, PageDown, PageUp, Enter, Space), except horizontal arrows are left
 * to the browser.
 */

import type { Row, Table } from '@tanstack/react-table';

import { useDataTableKeyboard } from './use-data-table-keyboard';

export interface UseTableKeyboardOptions<TData> {
  table: Table<TData>;
  enabled: boolean;
  viewportHeight?: number;
  onScrollToRow?: (rowIndex: number) => void;
  onRowActivate?: (row: Row<TData>) => void;
}

export interface UseTableKeyboardReturn {
  handleKeyDown: (event: React.KeyboardEvent) => void;
  handleContainerClick: () => void;
  handleContainerBlur: () => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
  focusedRowIndex: number;
}

export const useTableKeyboard = <TData>(options: UseTableKeyboardOptions<TData>): UseTableKeyboardReturn => {
  const { handleKeyDown, handleContainerClick, handleContainerBlur, containerRef, focusedRowIndex } =
    useDataTableKeyboard({ ...options, swallowHorizontalArrows: false });
  return { handleKeyDown, handleContainerClick, handleContainerBlur, containerRef, focusedRowIndex };
};
