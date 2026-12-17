/** Form mode of the DataTable root: the rows live in a TanStack Form array field instead of the `data` prop. */

import { Field } from '@repo/forms';
import type { ComponentProps, ReactNode } from 'react';

import type { DataTableData } from '../../types';

import { appendRowHandler, removeRowHandler } from './form-row-handlers';

interface FormModeOptions<TData extends DataTableData> {
  form: ComponentProps<typeof Field>['form'];
  name: string;
  readOnly: boolean;
  disabled: boolean;
  minRows: number;
  maxRows: number | undefined;
  defaultRow: Partial<TData> | undefined;
  render: (rows: TData[], onAddRow: () => void, onDeleteRow: (rowIndex: number) => void) => ReactNode;
}

/** Renders `render` over the field's rows, with add/delete handlers that write back through the field. */
export const renderFormModeField = <TData extends DataTableData>({
  form,
  name,
  readOnly,
  disabled,
  minRows,
  maxRows,
  defaultRow,
  render,
}: FormModeOptions<TData>) => (
  <Field
    form={form}
    name={name}
    mode="array">
    {/* oxlint-disable-next-line typescript/promise-function-async -- returns a ReactNode; React 19's ReactNode union includes Promise */}
    {(field) => {
      // SAFETY: an array-mode DataTable field holds the table's TData rows
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the SAFETY note above
      const rows = (field.state.value as TData[]) ?? [];
      const setRows = (next: TData[]) => {
        // SAFETY: the next rows replace the field's own TData[] value
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the field API's value type is erased to `never` for a form of unknown shape
        field.handleChange(next as never);
      };
      const limits = { readOnly, disabled, minRows, maxRows };

      return render(rows, appendRowHandler(rows, setRows, defaultRow, limits), removeRowHandler(rows, setRows, limits));
    }}
  </Field>
);
