/** Add/delete handlers for rows held in a form array field (the form owns the rows, not the `data` prop). */

import type { DataTableData } from '../../types';

export interface RowLimits {
  readOnly: boolean;
  disabled: boolean;
  minRows: number;
  maxRows?: number;
}

const isLocked = ({ readOnly, disabled }: RowLimits) => readOnly || disabled;

/** `maxRows` of 0 (or none) means unbounded. */
const atMaxRows = (maxRows: number | undefined, rowTotal: number) =>
  maxRows !== undefined && maxRows !== 0 && rowTotal >= maxRows;

/** Appends the consumer's `defaultRow` template (plus an `idx` counter), unless locked or at `maxRows`. */
export const appendRowHandler =
  <TData extends DataTableData>(
    rows: TData[],
    setRows: (next: TData[]) => void,
    defaultRow: Partial<TData> | undefined,
    limits: RowLimits,
  ) =>
  () => {
    if (isLocked(limits) || atMaxRows(limits.maxRows, rows.length)) {
      return;
    }
    // SAFETY: defaultRow is the consumer's template for a new TData row; missing fields are filled by the editors
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- Partial<TData> cannot be asserted to TData directly
    const newRow = { ...defaultRow, idx: rows.length + 1 } as unknown as TData;
    setRows([...rows, newRow]);
  };

/** Removes the row at `rowIndex`, unless locked or at `minRows`. */
export const removeRowHandler =
  <TData extends DataTableData>(rows: TData[], setRows: (next: TData[]) => void, limits: RowLimits) =>
  (rowIndex: number) => {
    if (isLocked(limits) || rows.length <= limits.minRows) {
      return;
    }
    setRows(rows.filter((_, idx) => idx !== rowIndex));
  };
