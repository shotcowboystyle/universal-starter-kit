/**
 * RowDetailEditor (native) — the row form as a FloatingPanel bottom sheet,
 * the same dialog/sheet split CellModalEditor.native makes. Props, staging
 * and footer match ./RowDetailEditor.tsx; backdrop tap and Android back
 * commit like "Done".
 */

import { PencilSimpleIcon } from '@phosphor-icons/react';
import { FloatingPanel } from '@repo/forms';
import { Text, View, YStack } from 'tamagui';

import type { DataTableData } from '../../types';

import { RowDetailFields, RowDetailFooter, rowHeading, useRowDetailEditor } from './row-detail-shared';
import type { RowDetailEditorProps } from './row-detail-shared';

export type { RowDetailEditorProps } from './row-detail-shared';

export const RowDetailEditor = <TData extends DataTableData>(props: RowDetailEditorProps<TData>) => {
  const { knobProps, draft, handleOpenChange, handleCancel, setDraftValue, rowNumber, triggerLabel, current } =
    useRowDetailEditor(props);

  return (
    <FloatingPanel
      open={draft !== null}
      onOpenChange={handleOpenChange}
      scrollable
      triggerSizing="content"
      triggerA11y={{ label: triggerLabel }}
      trigger={
        <View
          alignItems="center"
          justifyContent="center">
          <PencilSimpleIcon size={16} />
        </View>
      }>
      <YStack {...knobProps.gapLg}>
        <Text {...knobProps.heading}>{rowHeading(rowNumber)}</Text>
        <RowDetailFields
          {...props}
          current={current}
          setDraftValue={setDraftValue}
        />
        <RowDetailFooter
          {...props}
          onCancel={handleCancel}
          onDone={() => {
            handleOpenChange(false);
          }}
        />
      </YStack>
    </FloatingPanel>
  );
};
