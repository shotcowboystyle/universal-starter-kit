/**
 * CellModalEditor (native) — bottom-sheet editor for tall field types.
 *
 * The web implementation (./CellModalEditor.tsx) opens a centered Tamagui
 * Dialog sized with vh/vw units — neither the Dialog portal presentation nor
 * those units work on device. On native the owner's contract for oversized
 * cell edits is a bottom sheet, so this variant reuses the forms
 * FloatingPanel, whose native implementation is a React Native Modal bottom
 * sheet (same adaptive dialog/sheet split AdaptivePopup implements).
 *
 * Same props/API as ./CellModalEditor.tsx, same staging semantics (UX-023 /
 * Axiom 7 AGENCY): the inner editor edits a local draft seeded on open;
 * "Done" and backdrop-tap / Android-back commit the draft once through
 * `onCommit` (LC-21: the cell editor's draft commits on the outside close);
 * "Cancel" discards it. Cancel is never disabled (LC-30).
 */

import { FieldDisplay, FloatingPanel } from '@repo/forms';
import { useResolvedKnobs } from '@repo/theme';
import { Text, View, YStack } from 'tamagui';

import { t } from '../../shared/t';

import type { CellModalEditorProps } from './CellModalEditor';
import { CellModalFooter } from './CellModalFooter';
import { useCellDraftSession } from './use-cell-draft-session';

export type { CellModalEditorProps } from './CellModalEditor';

export const CellModalEditor = <T,>(props: CellModalEditorProps<T>) => {
  const { field, value, fieldProps, disabled, readOnly, children, title, label } = props;
  const { knobProps } = useResolvedKnobs();
  const { open, draft, handleOpenChange, handleCancel, handleDraftChange } = useCellDraftSession(props);

  return (
    <FloatingPanel
      open={open}
      onOpenChange={handleOpenChange}
      disabled={disabled ?? readOnly}
      scrollable
      trigger={
        <View
          opacity={disabled ? 0.5 : 1}
          flexDirection="row"
          alignItems="center"
          width="100%"
          paddingHorizontal="$1"
          paddingVertical="$1"
          {...(label !== undefined && label !== ''
            ? { accessibilityLabel: label, accessibilityRole: 'button' as const }
            : undefined)}>
          <FieldDisplay
            field={field}
            value={value}
            fieldProps={fieldProps}
          />
        </View>
      }>
      <YStack {...knobProps.gap}>
        <Text {...knobProps.heading}>{title ?? t('Edit')}</Text>
        <YStack minHeight={0}>{children(draft ? draft.value : value, handleDraftChange)}</YStack>
        <CellModalFooter
          onCancel={handleCancel}
          onDone={() => {
            handleOpenChange(false);
          }}
        />
      </YStack>
    </FloatingPanel>
  );
};
