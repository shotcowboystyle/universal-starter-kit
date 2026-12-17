/** RowDetailEditor internals shared by the web dialog and the native sheet. */

import { Button } from '@repo/forms';
import { useResolvedKnobs } from '@repo/theme';
import { useCallback, useRef, useState } from 'react';
import { Text, XStack, YStack } from 'tamagui';

import { t } from '../../shared/t';
import type { DataTableColumn, DataTableData } from '../../types';
import { withInterp } from '../../utils/with-interp';
import { DataTableCell } from '../DataTableCell';

import { changedColumns, columnKey } from './shared';
import type { ChildCellHidden } from './shared';

export interface RowDetailEditorProps<TData extends DataTableData> {
  row: TData;
  rowIndex: number;
  columns: DataTableColumn<TData>[];
  readOnly: boolean;
  compact: boolean;
  isCellHidden?: ChildCellHidden<TData>;
  /** Receives the edited row once per session, only when a value changed. */
  onCommit: (row: TData, changed: string[]) => void;
}

interface UseRowDraftSessionOptions<TData extends DataTableData> {
  row: TData;
  columns: DataTableColumn<TData>[];
  readOnly: boolean;
  onCommit: (row: TData, changed: string[]) => void;
}

/**
 * Staging contract (UX-023): the fields edit a draft copy of the row seeded on
 * open; closing commits it once, only when a value changed, unless the close
 * was flagged as a discard.
 */
const useRowDraftSession = <TData extends DataTableData>({
  row,
  columns,
  readOnly,
  onCommit,
}: UseRowDraftSessionOptions<TData>) => {
  const [draft, setDraft] = useState<TData | null>(null);
  const draftRef = useRef(draft);
  // Latest-value refs: the dialog's open/close callbacks read these after commit, never during render.
  // oxlint-disable-next-line react/refs -- latest-value ref sync; read only from event handlers
  draftRef.current = draft;
  const rowRef = useRef(row);
  // oxlint-disable-next-line react/refs -- latest-value ref sync; read only from event handlers
  rowRef.current = row;
  const onCommitRef = useRef(onCommit);
  // oxlint-disable-next-line react/refs -- latest-value ref sync; read only from event handlers
  onCommitRef.current = onCommit;
  const discardRef = useRef(false);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (next) {
        discardRef.current = false;
        const seeded = { ...rowRef.current };
        draftRef.current = seeded;
        setDraft(seeded);
        return;
      }
      const active = draftRef.current;
      if (!discardRef.current && !readOnly && active) {
        const changed = changedColumns(rowRef.current, active, columns);
        if (changed.length > 0) {
          onCommitRef.current(active, changed);
        }
      }
      discardRef.current = false;
      draftRef.current = null;
      setDraft(null);
    },
    [columns, readOnly],
  );

  const handleCancel = useCallback(() => {
    discardRef.current = true;
    handleOpenChange(false);
  }, [handleOpenChange]);

  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- cell editors emit the raw field value of whatever type the column holds
  const setDraftValue = useCallback((columnId: string, value: unknown) => {
    const { current } = draftRef;
    if (!current) {
      return;
    }
    // SAFETY: columnId is a key of the row's own columns and value comes from that column's editor
    const next = { ...current, [columnId]: value } as TData;
    draftRef.current = next;
    setDraft(next);
  }, []);

  return { draft, discardRef, handleOpenChange, handleCancel, setDraftValue };
};

/** Accessible name for the pencil trigger. */
const rowTriggerLabel = (readOnly: boolean, rowNumber: number): string =>
  withInterp(t(readOnly ? 'View row {{row}}' : 'Edit row {{row}}', { row: rowNumber }), {
    row: rowNumber,
  });

/** Everything both RowDetailEditor variants read before rendering: knobs, draft session, labels. */
export const useRowDetailEditor = <TData extends DataTableData>({
  row,
  rowIndex,
  columns,
  readOnly,
  compact,
  onCommit,
}: RowDetailEditorProps<TData>) => {
  const { knobProps } = useResolvedKnobs({ compact });
  const session = useRowDraftSession({ row, columns, readOnly, onCommit });
  const rowNumber = rowIndex + 1;
  return {
    ...session,
    knobProps,
    rowNumber,
    triggerLabel: rowTriggerLabel(readOnly, rowNumber),
    current: session.draft ?? row,
  };
};

/** Dialog / sheet heading for row `rowNumber`. */
export const rowHeading = (rowNumber: number): string =>
  withInterp(t('Row {{row}}', { row: rowNumber }), { row: rowNumber });

interface RowDetailFieldsProps<TData extends DataTableData> {
  columns: DataTableColumn<TData>[];
  rowIndex: number;
  readOnly: boolean;
  compact: boolean;
  isCellHidden?: ChildCellHidden<TData>;
  current: TData;
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- cell editors emit the raw field value of whatever type the column holds
  setDraftValue: (columnId: string, value: unknown) => void;
}

/** One labelled editor per visible column of the row being edited. */
export const RowDetailFields = <TData extends DataTableData>({
  columns,
  current,
  rowIndex,
  readOnly,
  compact,
  isCellHidden,
  setDraftValue,
}: RowDetailFieldsProps<TData>) => {
  const { knobProps } = useResolvedKnobs({ compact });
  return columns.map((col) => {
    const columnId = columnKey(col);
    if (isCellHidden?.(current, columnId, rowIndex)) {
      return null;
    }
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- ColumnDef header is a string or a render function; only a string is a label
    const label = typeof col.header === 'string' ? col.header : columnId;
    return (
      <YStack
        key={columnId}
        {...knobProps.gap}>
        <Text {...knobProps.label}>{label}</Text>
        <DataTableCell
          // SAFETY: columnId comes from columnKey(col), a key of this row's own columns
          value={current[columnId as keyof TData]}
          onChange={(value) => {
            setDraftValue(columnId, value);
          }}
          field={col.field ?? 'input'}
          fieldProps={col.fieldProps}
          readOnly={readOnly}
          compact={false}
          columnId={columnId}
          columnLabel={label}
          rowIndex={rowIndex}
          rowData={current}
        />
      </YStack>
    );
  });
};

interface RowDetailFooterProps {
  readOnly: boolean;
  compact: boolean;
  onCancel: () => void;
  onDone: () => void;
  /** Paint "Done" with the accent theme (web dialog). */
  accentDone?: boolean;
}

/** Cancel/Done footer; a read-only row opens for viewing with a single "Close". */
export const RowDetailFooter = ({ readOnly, compact, onCancel, onDone, accentDone = false }: RowDetailFooterProps) => {
  const { knobProps } = useResolvedKnobs({ compact });
  return (
    <XStack
      {...knobProps.gap}
      justifyContent="flex-end">
      {readOnly ? (
        <Button onPress={onCancel}>{t('Close')}</Button>
      ) : (
        <>
          <Button onPress={onCancel}>{t('Cancel')}</Button>
          <Button
            theme={accentDone ? 'accent' : undefined}
            onPress={onDone}>
            {t('Done')}
          </Button>
        </>
      )}
    </XStack>
  );
};
