/**
 * CellModalEditor — wraps tall field types (FileUpload, Signature, RichText,
 * etc.) in a forms FloatingPanel that opens on cell click. The cell shows a
 * compact `FieldDisplay` summary; a click opens the full editor in a panel
 * that attaches to the cell it was opened from (MPO-38 cover contract), the
 * same FloatingPanel the native variant uses (a sheet there and at 640 and
 * below). It never grows the row (LC-06).
 *
 * The panel is a staging buffer (UX-023 / Axiom 7 AGENCY): the inner editor
 * is wired to a local draft seeded from the committed value on open — nothing
 * reaches the row while the panel is open. "Done" commits the draft once via
 * `onCommit`; an outside click also commits (LC-21: a cell editor's draft
 * still commits on the outside-click close); "Cancel" and Escape discard the
 * draft and leave the row untouched. Cancel is never disabled (LC-30) and the
 * footer stays within the two-action budget (LC-31).
 */

import { FieldDisplay, FloatingPanel } from '@repo/forms';
import type { FieldDisplayProps, FieldDisplayType } from '@repo/forms';
import { TableCellContext } from '@repo/table-primitives';
import { useResolvedKnobs } from '@repo/theme';
import { useEffect } from 'react';
import type { ReactNode, RefObject } from 'react';
import { Text, View, YStack, isWeb } from 'tamagui';

import { t } from '../../shared/t';

import { CellModalFooter } from './CellModalFooter';
import { useCellDraftSession } from './use-cell-draft-session';

export interface CellModalEditorProps<T> {
  field: FieldDisplayType;
  value: T;
  fieldProps?: FieldDisplayProps['fieldProps'];
  disabled?: boolean;
  readOnly?: boolean;
  /** Commits the staged draft to the row. Fires at most once per session. */
  onCommit: (value: T) => void;
  /**
   * Full editor mounted inside the panel, wired to the staged draft: render
   * with `draftValue` and report edits through `onDraftChange` — never
   * straight to the row.
   */
  children: (draftValue: T, onDraftChange: (value: T) => void) => ReactNode;
  /** Title shown in the panel header. */
  title?: string;
  /**
   * Accessible name for the chromeless cell trigger (column header).
   * Chromeless faces have no field label, so the trigger announces this.
   */
  label?: string;
}

// The panel is not a table cell: restores full field chrome inside it.
const OUT_OF_CELL_CONTEXT = { inTableCell: false };

const ACTIVATION_KEYS = new Set(['Enter', ' ']);

// FloatingPanel reports every close as onOpenChange(false). Escape is a
// dismissal, not a confirm, so it is flagged in the capture phase, before
// the panel's own Escape listener closes it.
const useEscapeDiscard = (open: boolean, discardRef: RefObject<boolean>) => {
  useEffect(() => {
    if (!open || !isWeb || typeof document === 'undefined') {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the effect returns a cleanup on other paths; a bare return trips consistent-return
      return undefined;
    }
    const flagEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        discardRef.current = true;
      }
    };
    document.addEventListener('keydown', flagEscape, true);
    return () => {
      document.removeEventListener('keydown', flagEscape, true);
    };
  }, [open, discardRef]);
};

interface ModalCellTriggerProps {
  field: FieldDisplayType;
  value: unknown;
  fieldProps?: FieldDisplayProps['fieldProps'];
  label?: string;
  open: boolean;
  disabled?: boolean;
  /** `disabled ?? readOnly`: the trigger neither opens nor shows pointer affordances. */
  locked?: boolean;
  onActivate: () => void;
}

/** The cell face: FieldDisplay summary that opens the panel (web: keyboard-operable button). */
const ModalCellTrigger = ({
  field,
  value,
  fieldProps,
  label,
  open,
  disabled,
  locked,
  onActivate,
}: ModalCellTriggerProps) => {
  const handleKeyDown = (event: { key?: string; preventDefault: () => void; stopPropagation: () => void }) => {
    if (locked || !ACTIVATION_KEYS.has(event.key ?? '')) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onActivate();
  };

  return (
    <View
      cursor={locked ? 'default' : 'pointer'}
      opacity={disabled ? 0.5 : 1}
      flexDirection="row"
      alignItems="center"
      width="100%"
      paddingHorizontal="$1"
      paddingVertical="$1"
      hoverStyle={locked ? undefined : { backgroundColor: '$backgroundHover' }}
      // LC-71: parent CellWrapper paints the one ring on the cell boundary.
      outlineWidth={0}
      focusVisibleStyle={{ outlineWidth: 0 }}
      {...(isWeb && !locked
        ? {
            role: 'button' as const,
            tabIndex: 0,
            'aria-label': label,
            'aria-haspopup': 'dialog' as const,
            'aria-expanded': open,
            onKeyDown: handleKeyDown,
          }
        : undefined)}>
      <FieldDisplay
        field={field}
        value={value}
        fieldProps={fieldProps}
      />
    </View>
  );
};

export const CellModalEditor = <T,>({
  field,
  value,
  fieldProps,
  disabled,
  readOnly,
  onCommit,
  children,
  title,
  label,
}: CellModalEditorProps<T>) => {
  const { knobProps } = useResolvedKnobs();
  const { open, draft, discardRef, handleOpen, handleOpenChange, handleCancel, handleDraftChange } =
    useCellDraftSession({ value, onCommit, disabled, readOnly });

  useEscapeDiscard(open, discardRef);

  const triggerLocked = disabled ?? readOnly;
  const trigger = (
    <ModalCellTrigger
      field={field}
      value={value}
      fieldProps={fieldProps}
      label={label}
      open={open}
      disabled={disabled}
      locked={triggerLocked}
      onActivate={handleOpen}
    />
  );

  return (
    <FloatingPanel
      open={open}
      onOpenChange={handleOpenChange}
      disabled={triggerLocked}
      trigger={trigger}>
      <YStack
        {...knobProps.gap}
        width={720}
        maxWidth="90vw"
        data-testid="cell-modal-editor-panel"
        data-dismiss-class="compose">
        <Text {...knobProps.heading}>{title ?? t('Edit')}</Text>
        {/* The panel is not a table cell: restore full field chrome. React
            context flows in because the panel renders inline (no portal). */}
        <YStack
          flexShrink={1}
          minHeight={0}>
          <TableCellContext.Provider value={OUT_OF_CELL_CONTEXT}>
            {children(draft ? draft.value : value, handleDraftChange)}
          </TableCellContext.Provider>
        </YStack>
        <CellModalFooter
          onCancel={handleCancel}
          onDone={() => {
            handleOpenChange(false);
          }}
          accentDone
        />
      </YStack>
    </FloatingPanel>
  );
};
