/**
 * DataTableCell - renders the appropriate field component based on column fieldType.
 *
 * Every cell in DataTable is a field. The fieldType determines which input renders.
 * When readOnly is true, the field component is rendered in read-only mode.
 *
 * All field types render their actual form component from @repo/forms
 * in standalone mode using value/onValueChange (no form.Field binding).
 */

import { useResolvedKnobs } from '@repo/theme';
import { useCallback, useRef } from 'react';

import type { DataTableData, DataTableFieldProps, DataTableField } from '../../types';
import { alignToFlex, getDefaultColumnAlign } from '../../utils/column-align';

import {
  CELL_EDITORS,
  renderCustomCell,
  renderInlineText,
  renderMoneyCell,
  renderReadOnlyCell,
  splitFieldProps,
} from './cell-editors';
import type { CellFieldProps } from './cell-editors';

export interface DataTableCellProps {
  /** Current cell value */
  value: unknown;
  /** Field type - determines which input renders. Defaults to "input" */
  field?: DataTableField;
  /** Props to pass to the field component */
  fieldProps?: DataTableFieldProps;
  /** Callback when value changes */
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- public callback; the committed value's type is set by the column's field type
  onChange: (value: unknown) => void;
  /** Read-only mode - field is visible but not editable */
  readOnly?: boolean;
  /** Disabled state */
  disabled?: boolean;
  /** Column ID for accessibility */
  columnId: string;
  /**
   * Human-readable column header text. Chromeless in-cell fields have no
   * field label, so sheet/popover triggers (select, combobox) use this as
   * their accessible name instead of the technical columnId.
   */
  columnLabel?: string;
  /** Row index for accessibility */
  rowIndex: number;
  /** Row data for custom render */
  rowData?: DataTableData;
  /** Size token for field sizing */
  size?: string;
  /** Use compact density (tighter layout gaps; control size unchanged) */
  compact?: boolean;
  /**
   * For linked daterange columns: the value of the linked (end date) column.
   * When set, renders a DateRangePicker with this cell as "from" and linkedValue as "to".
   */
  linkedValue?: unknown;
  /**
   * For linked daterange columns: callback to update the linked (end date) column.
   */
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- public callback; the linked column's value type is set by its field type
  onLinkedChange?: (value: unknown) => void;
}

const EMPTY_FIELD_PROPS: DataTableFieldProps = {};

/**
 * Keeps `onChange` behind a ref so the returned handler's identity stays stable
 * across parent re-renders. WiredTable/DataTable pass a fresh inline onChange
 * every render; fields that sync via useEffect([onChange]) (OTP, Phone, …)
 * would otherwise re-emit and loop (SB-T2-10). Commits are blocked while
 * read-only or disabled.
 */
const useGuardedChange = (onChange: DataTableCellProps['onChange'], blocked: boolean) => {
  const onChangeRef = useRef(onChange);
  // oxlint-disable-next-line react/refs -- latest-callback ref: handleChange stays stable while calling the current onChange (SB-T2-10)
  onChangeRef.current = onChange;
  return useCallback(
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- receives every field editor's emitted value; forwarded untouched to onChange
    (newValue: unknown) => {
      if (!blocked) {
        onChangeRef.current(newValue);
      }
    },
    [blocked],
  );
};

// oxlint-disable-next-line typescript/promise-function-async -- returns a ReactNode; React 19's ReactNode union includes Promise
export const DataTableCell = ({
  value,
  field = 'input',
  fieldProps = EMPTY_FIELD_PROPS,
  onChange,
  readOnly = false,
  disabled = false,
  columnId,
  columnLabel,
  rowData,
  size,
  compact,
  linkedValue,
}: DataTableCellProps) => {
  // Cells are always compact unless caller explicitly opts out — table rows
  // are 40-44px tall, so default-sized fields overflow the row.
  const { knobProps } = useResolvedKnobs({ size, compact: compact ?? true });
  const passthrough: CellFieldProps = fieldProps;
  const { named, rest } = splitFieldProps(fieldProps);
  const inert = disabled || readOnly;
  const handleChange = useGuardedChange(onChange, inert);

  const ctx = {
    value,
    handleChange,
    readOnly,
    disabled,
    inert,
    rowData,
    fieldProps,
    passthrough,
    named,
    rest,
    cellName: passthrough['aria-label'] ?? columnLabel ?? columnId,
    // DG-TBL-01: default cell justification from field/data type (overridable via align).
    cellJustify: alignToFlex(getDefaultColumnAlign({ id: columnId, field, fieldProps })),
    knobProps,
    linkedValue,
  };

  if (field === 'custom' && named.render) {
    return renderCustomCell(ctx, named.render);
  }
  if (field === 'money') {
    return renderMoneyCell(ctx);
  }
  if (readOnly) {
    return renderReadOnlyCell(ctx, field);
  }
  return (CELL_EDITORS[field] ?? renderInlineText)(ctx);
};
