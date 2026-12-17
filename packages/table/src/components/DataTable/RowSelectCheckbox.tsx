import { Checkbox } from '@repo/forms';
import { useTranslation } from 'react-i18next';

import { withInterp } from '../../utils/with-interp';

import type { CardRow } from './DataTableMobileCards';

interface RowSelectCheckboxProps<TRow extends CardRow<unknown>> {
  row: TRow;
  index: number;
  disabled: boolean;
  compact: boolean;
  selectRowLabel?: (row: TRow, rowIndex: number) => string;
}

/** Per-row selection checkbox shared by the card and document-list layouts. */
export const RowSelectCheckbox = <TRow extends CardRow<unknown>>({
  row,
  index,
  disabled,
  compact,
  selectRowLabel,
}: RowSelectCheckboxProps<TRow>) => {
  const { t } = useTranslation();
  return (
    <Checkbox
      checked={row.getIsSelected()}
      onChange={(checked) => {
        if (disabled) {
          return;
        }
        row.toggleSelected?.(checked !== false);
      }}
      disabled={disabled}
      checkboxProps={{
        'aria-label':
          selectRowLabel?.(row, index) ??
          withInterp(t('Select row {{row}}', { row: index + 1 }), {
            row: index + 1,
          }),
      }}
      compact={compact}
    />
  );
};
