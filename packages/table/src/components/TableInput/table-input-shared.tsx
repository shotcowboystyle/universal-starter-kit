/** TableInput internals shared by the web grid and the native list. */

import { Field, useFormField, useResolvedValidators } from '@repo/forms';
import type { AnyFormApi } from '@repo/forms';
import { getTableCellPadding } from '@repo/table-primitives';
import { useResolvedKnobs } from '@repo/theme';
import { useCallback } from 'react';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme } from 'tamagui';

import type { DataTableColumn, DataTableData } from '../../types';

import { generateRowId, isEmptyRows } from './shared';
import type { ChildCellHidden } from './shared';

/** Stable default for `data`, so the inner list's memoized work survives re-renders. */
const EMPTY_ROWS: never[] = [];

export interface TableInputProps<TData extends DataTableData = DataTableData> {
  /** Data array for the table (ignored in favor of form state in the form branch) */
  data?: TData[];
  /** Column definitions with field type for cell rendering */
  columns: DataTableColumn<TData>[];
  /** Canonical change callback — fires with the full row array on every mutation (LC-14) */
  onChange?: (rows: TData[]) => void;
  /** @deprecated Alias for `onChange`; fires from the same emit site */
  onDataChange?: (data: TData[]) => void;
  /** Callback when a specific cell changes (fires before onChange/onDataChange) */
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the value is whatever the column's editor emits; the column owns its type
  onCellChange?: (rowIndex: number, columnId: string, value: unknown) => void;
  /** Form field name for TanStack Form integration */
  name?: string;
  /** TanStack Form instance (resolved from `<Form>` context when omitted) */
  form?: AnyFormApi;
  /** Validators registered on the form field (form branch only) */
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- passed through verbatim to the forms package's useResolvedValidators
  validators?: Record<string, unknown>;
  /** Adds a required validator (form branch only) */
  required?: boolean;
  /** Renders a skeleton placeholder table instead of data */
  skeleton?: boolean;
  /** Whether the table is read-only */
  readOnly?: boolean;
  /** Whether to show row numbers */
  showRowNumbers?: boolean;
  /** Whether to show add row button */
  showAddRow?: boolean;
  /** Whether to show delete row buttons */
  showDeleteRow?: boolean;
  /** Minimum number of rows */
  minRows?: number;
  /** Maximum number of rows */
  maxRows?: number;
  /** Default values for new rows */
  defaultRow?: Partial<TData>;
  /** Empty state message */
  emptyMessage?: string;
  /** Accessible label */
  'aria-label'?: string;
  /**
   * Nested density (LC-73). Child tables sit on a form surface, so compact
   * is the default — a child table is a dense in-form editor, not a page table.
   */
  compact?: boolean;
  /**
   * Leading grab handle + keyboard reorder via kanbanDnd. ChildTable turns
   * this on and writes `idx` on the change payload (MPO-22). Web only.
   */
  enableReorder?: boolean;
  /** Per-row button that opens the row in a detail editor (MPO-22). */
  rowDetail?: boolean;
  /** Fields the detail editor shows. Defaults to `columns`. */
  detailColumns?: DataTableColumn<TData>[];
  /** Hides one row's cell, in the grid and in the detail editor. */
  isCellHidden?: ChildCellHidden<TData>;
}

export interface TableInputInnerProps<TData extends DataTableData> {
  rows: TData[];
  commit: (next: TData[]) => void;
  columns: DataTableColumn<TData>[];
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- same contract as TableInputProps.onCellChange
  onCellChange?: (rowIndex: number, columnId: string, value: unknown) => void;
  skeleton: boolean;
  readOnly: boolean;
  showRowNumbers: boolean;
  showAddRow: boolean;
  showDeleteRow: boolean;
  minRows?: number;
  maxRows?: number;
  defaultRow?: Partial<TData>;
  emptyMessage: string;
  ariaLabel: string;
  compact: boolean;
  enableReorder: boolean;
  rowDetail: boolean;
  detailColumns: DataTableColumn<TData>[];
  isCellHidden?: ChildCellHidden<TData>;
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- i18next interpolation bag; values are arbitrary interpolation inputs
  t: (key: string, options?: Record<string, unknown>) => string;
}

interface TableInputChrome {
  theme: ReturnType<typeof useTheme>;
  knobProps: ReturnType<typeof useResolvedKnobs>['knobProps'];
  cellPad: ReturnType<typeof getTableCellPadding>;
  chromePx: number;
}

/** Theme + knob-derived chrome metrics every TableInput body reads. */
export const useTableInputChrome = (compact: boolean): TableInputChrome => {
  const theme = useTheme();
  const { knobProps } = useResolvedKnobs({ compact });
  const cellPad = getTableCellPadding(knobProps.space);
  const chromePx = knobProps.nestedControl.px;
  return { theme, knobProps, cellPad, chromePx };
};

interface UseTableInputRowsOptions<TData extends DataTableData> {
  rows: TData[];
  commit: (next: TData[]) => void;
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- same contract as TableInputProps.onCellChange
  onCellChange?: (rowIndex: number, columnId: string, value: unknown) => void;
  minRows?: number;
  maxRows?: number;
  defaultRow?: Partial<TData>;
  /** Called with the generated id of a freshly added row (web focuses it). */
  onRowAdded?: (id: string) => void;
}

/** Row CRUD (edit cell, add, delete, commit the detail editor) over `rows`/`commit`. */
export const useTableInputRows = <TData extends DataTableData>({
  rows,
  commit,
  onCellChange,
  minRows,
  maxRows,
  defaultRow,
  onRowAdded,
}: UseTableInputRowsOptions<TData>) => {
  const handleCellChange = useCallback(
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- same contract as onCellChange
    (rowIndex: number, columnId: string, value: unknown) => {
      onCellChange?.(rowIndex, columnId, value);
      const newData = [...rows];
      newData[rowIndex] = {
        ...newData[rowIndex],
        [columnId]: value,
      };
      commit(newData);
    },
    [rows, commit, onCellChange],
  );

  const handleAddRow = useCallback(() => {
    if (maxRows !== undefined && maxRows !== 0 && rows.length >= maxRows) {
      return;
    }
    const id = generateRowId();
    onRowAdded?.(id);
    // SAFETY: a new row is the caller's defaultRow plus a generated id; the remaining fields start unset by design
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion, anti-slop/no-chained-type-assertions -- see SAFETY above; TS needs the unknown hop for a partial row
    const newRow = {
      id,
      ...defaultRow,
    } as unknown as TData;
    commit([...rows, newRow]);
  }, [rows, commit, defaultRow, maxRows, onRowAdded]);

  const handleDeleteRow = useCallback(
    (rowIndex: number) => {
      if (minRows !== undefined && minRows !== 0 && rows.length <= minRows) {
        return;
      }
      commit(rows.filter((_, index) => index !== rowIndex));
    },
    [rows, commit, minRows],
  );

  const handleRowDetailCommit = useCallback(
    (rowIndex: number, next: TData, changed: string[]) => {
      for (const columnId of changed) {
        // SAFETY: `changed` holds columnKey() values of this row type's columns
        onCellChange?.(rowIndex, columnId, next[columnId as keyof TData]);
      }
      commit(rows.map((row, index) => (index === rowIndex ? next : row)));
    },
    [rows, commit, onCellChange],
  );

  const canAddRow = maxRows === undefined || maxRows === 0 || rows.length < maxRows;
  const canDelete = minRows === undefined || minRows === 0 || rows.length > minRows;

  return { handleCellChange, handleAddRow, handleDeleteRow, handleRowDetailCommit, canAddRow, canDelete };
};

/**
 * The three-branch render both platforms share: skeleton → standalone →
 * form-integrated `<Field>` (`useFormField()` context resolution and resolved
 * validators). `Inner` is the platform's grid/list.
 */
export const TableInputShell = <TData extends DataTableData = DataTableData>(
  props: TableInputProps<TData> & { Inner: ComponentType<TableInputInnerProps<TData>> },
) => {
  const {
    Inner,
    data = EMPTY_ROWS,
    columns,
    onChange,
    // oxlint-disable-next-line typescript/no-deprecated -- this component implements the deprecated alias (LC-14)
    onDataChange,
    onCellChange,
    name,
    form: formProp,
    validators,
    required,
    skeleton = false,
    readOnly = false,
    showRowNumbers = true,
    showAddRow = true,
    showDeleteRow = true,
    minRows,
    maxRows,
    defaultRow,
    emptyMessage,
    'aria-label': ariaLabel,
    compact = true,
    enableReorder = false,
    rowDetail = false,
    detailColumns,
    isCellHidden,
  } = props;
  const { t } = useTranslation();
  const { resolvedForm } = useFormField({ form: formProp });
  const resolvedAriaLabel = ariaLabel ?? t('Table input');
  const resolvedValidators = useResolvedValidators(required, validators, resolvedAriaLabel, name, isEmptyRows);

  // Single emit site: canonical onChange plus deprecated alias (LC-14).
  const emitChange = useCallback(
    (next: TData[]) => {
      onChange?.(next);
      onDataChange?.(next);
    },
    [onChange, onDataChange],
  );

  const innerProps = {
    columns,
    onCellChange,
    skeleton,
    readOnly,
    showRowNumbers,
    showAddRow,
    showDeleteRow,
    minRows,
    maxRows,
    defaultRow,
    emptyMessage: emptyMessage ?? t('No rows'),
    ariaLabel: resolvedAriaLabel,
    compact,
    enableReorder,
    rowDetail,
    detailColumns: detailColumns ?? columns,
    isCellHidden,
    t,
  };

  // Branch 1: skeleton loading
  if (skeleton) {
    return (
      <Inner
        rows={[]}
        commit={emitChange}
        {...innerProps}
      />
    );
  }

  // Branch 2: standalone (controlled via data/onChange)
  if (!resolvedForm || name === undefined || name === '') {
    return (
      <Inner
        rows={data}
        commit={emitChange}
        {...innerProps}
      />
    );
  }

  // Branch 3: form-integrated (TanStack Form)
  return (
    <Field
      form={resolvedForm}
      name={name}
      validators={resolvedValidators}>
      {(field) => (
        <Inner
          // Form state wins; the `data` fallback covers only the uninitialized
          // instant before the field registers. A `data` prop diverging from
          // form state is never load-bearing here (D-16 rider).
          // SAFETY: this field is registered by this component and only ever written with TData[] via commit
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TanStack Form types the value loosely; see SAFETY above
          rows={(field.state.value as TData[] | undefined) ?? data}
          commit={(next) => {
            field.handleChange(next);
            emitChange(next);
          }}
          {...innerProps}
        />
      )}
    </Field>
  );
};
