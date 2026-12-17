import { Button } from '@repo/forms';
import { useResolvedKnobs } from '@repo/theme';
import { XStack } from 'tamagui';

import { t } from '../../shared/t';

interface CellModalFooterProps {
  onCancel: () => void;
  onDone: () => void;
  /** Paint "Done" with the accent theme (web panel). */
  accentDone?: boolean;
}

/** Two-action footer (LC-31) shared by the web panel and the native sheet. */
export const CellModalFooter = ({ onCancel, onDone, accentDone = false }: CellModalFooterProps) => {
  const { knobProps } = useResolvedKnobs();
  return (
    <XStack
      {...knobProps.gap}
      justifyContent="flex-end">
      {/* LC-30 CANCEL-ALWAYS-LIVE: the discard exit never disables. */}
      <Button onPress={onCancel}>{t('Cancel')}</Button>
      <Button
        theme={accentDone ? 'accent' : undefined}
        onPress={onDone}>
        {t('Done')}
      </Button>
    </XStack>
  );
};
