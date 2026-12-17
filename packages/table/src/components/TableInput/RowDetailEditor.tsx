/**
 * RowDetailEditor — the child-table row opened as a form (the grid
 * row's "Edit" form). The grid shows the list-view columns; the detail editor
 * shows every `columns` entry for one row, full-size, in a dialog.
 *
 * Same staging contract as CellModalEditor (UX-023): the fields edit a draft
 * copy of the row seeded on open. "Done" and an outside click commit the
 * draft once; "Cancel" and Escape discard it. A read-only row opens for
 * viewing with a single "Close".
 *
 * The pencil is the dialog's `Dialog.Trigger`: tamagui's modal close returns
 * focus to the trigger ref and nowhere else, so without it every close
 * dropped focus on <body> (MPO-471).
 */

import { PencilSimpleIcon } from '@phosphor-icons/react';
import { Button } from '@repo/forms';
import { TableCellContext } from '@repo/table-primitives';
import { DialogContent, DialogOverlay, ScrollView } from '@repo/ui';
import { Dialog, YStack } from 'tamagui';

import type { DataTableData } from '../../types';

import { RowDetailFields, RowDetailFooter, rowHeading, useRowDetailEditor } from './row-detail-shared';
import type { RowDetailEditorProps } from './row-detail-shared';

/** The detail form renders full-size editors, not in-cell ones. */
const OUTSIDE_TABLE_CELL = { inTableCell: false };

export type { RowDetailEditorProps } from './row-detail-shared';

export const RowDetailEditor = <TData extends DataTableData>(props: RowDetailEditorProps<TData>) => {
  const {
    knobProps,
    draft,
    discardRef,
    handleOpenChange,
    handleCancel,
    setDraftValue,
    rowNumber,
    triggerLabel,
    current,
  } = useRowDetailEditor(props);

  return (
    <Dialog
      open={draft !== null}
      onOpenChange={handleOpenChange}
      modal>
      <Dialog.Trigger asChild>
        <Button
          chromeless
          compact={props.compact}
          hitSlop={knobProps.nestedControl.hitSlop}
          aria-label={triggerLabel}>
          <PencilSimpleIcon size={16} />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <DialogOverlay opacity={0.5} />
        <DialogContent
          maxWidth={720}
          maxHeight="80vh"
          width="90vw"
          onEscapeKeyDown={() => {
            discardRef.current = true;
          }}>
          <Dialog.Title {...knobProps.heading}>{rowHeading(rowNumber)}</Dialog.Title>
          <ScrollView
            flexShrink={1}
            minHeight={0}>
            <TableCellContext.Provider value={OUTSIDE_TABLE_CELL}>
              <YStack {...knobProps.gapLg}>
                <RowDetailFields
                  {...props}
                  current={current}
                  setDraftValue={setDraftValue}
                />
              </YStack>
            </TableCellContext.Provider>
          </ScrollView>
          <RowDetailFooter
            {...props}
            onCancel={handleCancel}
            onDone={() => {
              handleOpenChange(false);
            }}
            accentDone
          />
        </DialogContent>
      </Dialog.Portal>
    </Dialog>
  );
};
