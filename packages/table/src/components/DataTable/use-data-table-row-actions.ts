import { useCallback } from 'react';

import type { DataTableData, DataTableProps } from '../../types';

interface UseDataTableRowActionsOptions<TData extends DataTableData> {
  data: DataTableProps<TData>['data'];
  onCellChange: DataTableProps<TData>['onCellChange'];
  onDataChange: DataTableProps<TData>['onDataChange'];
  defaultRow: DataTableProps<TData>['defaultRow'];
  readOnly: boolean;
  disabled: boolean;
  isFormMode: boolean;
  minRows: number;
  maxRows?: number;
}

/**
 * Edit / add / delete handlers behind the DataTable grid (web) and list
 * (native). Mutations are forwarded to `onDataChange` only outside form mode
 * (form mode commits through the field instead).
 */
export const useDataTableRowActions = <TData extends DataTableData>({
  data,
  onCellChange,
  onDataChange,
  defaultRow,
  readOnly,
  disabled,
  isFormMode,
  minRows,
  maxRows,
}: UseDataTableRowActionsOptions<TData>) => {
  const handleCellChange = useCallback(
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a cell value is whatever the column's field editor emits; it is forwarded untouched to the consumer
    async (rowIndex: number, columnId: string, newValue: unknown) => {
      if (readOnly || disabled) {
        return;
      }
      const previousValue: unknown = data[rowIndex]?.[columnId];
      // Bail on no-op commits so a field that re-emits the same primitive value
      // (e.g. OTP sync effects) cannot force a new data array every render.
      if (Object.is(previousValue, newValue)) {
        return;
      }
      if (onCellChange) {
        const result = await onCellChange(rowIndex, columnId, newValue, previousValue);
        if (result === false) {
          return;
        }
      }
      if (!isFormMode && onDataChange) {
        const newData = [...data];
        newData[rowIndex] = { ...newData[rowIndex], [columnId]: newValue };
        onDataChange(newData);
      }
    },
    [readOnly, disabled, data, onCellChange, isFormMode, onDataChange],
  );

  const handleAddRow = useCallback(() => {
    // maxRows undefined or 0 means unbounded
    const atMaxRows = data.length >= (maxRows === undefined || maxRows === 0 ? Number.POSITIVE_INFINITY : maxRows);
    if (readOnly || disabled || atMaxRows) {
      return;
    }
    // SAFETY: defaultRow is the consumer's template for a new TData row; missing fields are filled by the editors
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- see the SAFETY note above
    const newRow = { ...defaultRow, idx: data.length + 1 } as unknown as TData;
    if (!isFormMode && onDataChange) {
      onDataChange([...data, newRow]);
    }
  }, [readOnly, disabled, maxRows, data, defaultRow, isFormMode, onDataChange]);

  const handleDeleteRow = useCallback(
    (rowIndex: number) => {
      if (readOnly || disabled || data.length <= minRows) {
        return;
      }
      if (!isFormMode && onDataChange) {
        onDataChange(data.filter((_, idx) => idx !== rowIndex));
      }
    },
    [readOnly, disabled, minRows, data, isFormMode, onDataChange],
  );

  return { handleCellChange, handleAddRow, handleDeleteRow };
};
