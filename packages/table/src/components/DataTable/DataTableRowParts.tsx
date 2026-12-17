/** Row-level pieces the web grid and the native list render identically. */

import { TrashIcon } from '@phosphor-icons/react';
import { Button } from '@repo/forms';
import { Table } from '@repo/table-primitives';
import type React from 'react';
import { useTranslation } from 'react-i18next';

import { withInterp } from '../../utils/with-interp';

/** Accessible name of a row's expand/collapse toggle. */
export const expandToggleLabel = (
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- i18next interpolation bag; values are arbitrary interpolation inputs
  t: (key: string, options?: Record<string, unknown>) => string,
  expanded: boolean,
  rowNumber: number,
): string =>
  expanded
    ? withInterp(t('Collapse row {{row}}', { row: rowNumber }), { row: rowNumber })
    : withInterp(t('Expand row {{row}}', { row: rowNumber }), { row: rowNumber });

interface DeleteRowButtonProps {
  disabled: boolean;
  rowIndex: number;
  onDelete: (rowIndex: number) => void;
}

export const DeleteRowButton = ({ disabled, rowIndex, onDelete }: DeleteRowButtonProps) => {
  const { t } = useTranslation();
  return (
    <Button
      chromeless
      circular
      icon={TrashIcon}
      disabled={disabled}
      onPress={() => {
        onDelete(rowIndex);
      }}
      aria-label={withInterp(t('Delete row {{row}}', { row: rowIndex + 1 }), {
        row: rowIndex + 1,
      })}
    />
  );
};

interface ExpandedSubRowProps {
  /** Columns the sub-component spans (visible leaf columns plus the chrome columns). */
  colSpan: number;
  children: React.ReactNode;
}

/** Full-width row under an expanded row, hosting its sub-component. */
export const ExpandedSubRow = ({ colSpan, children }: ExpandedSubRowProps) => (
  <Table.Row backgroundColor="$color2">
    <Table.Cell {...{ colSpan }}>{children}</Table.Cell>
  </Table.Row>
);
