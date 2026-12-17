import { Button } from '@repo/forms';
import type { ReactNode } from 'react';
import { Input, XStack, YStack } from 'tamagui';

import { t } from '../shared/t';

interface BubbleEditFormProps {
  /** Optional caption above the input. */
  heading?: ReactNode;
  placeholder: string;
  value: string;
  onChangeText: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  /** Accessible name of the Save button. */
  saveLabel: string;
}

/** The inline input with Cancel / Save that `ImageBubble` and `LinkBubble` swap in while editing. */
export const BubbleEditForm = ({
  heading,
  placeholder,
  value,
  onChangeText,
  onSave,
  onCancel,
  saveLabel,
}: BubbleEditFormProps) => (
  <YStack gap="$1.5">
    {heading}
    <Input
      size="$2"
      placeholder={placeholder}
      value={value}
      onChangeText={onChangeText}
      onSubmitEditing={onSave}
      autoFocus
      minWidth={220}
    />
    <XStack
      gap="$1"
      justifyContent="flex-end">
      <Button
        size="$2"
        onPress={onCancel}
        aria-label={t('Cancel')}>
        {t('Cancel')}
      </Button>
      <Button
        size="$2"
        theme="active"
        onPress={onSave}
        aria-label={saveLabel}>
        {t('Save')}
      </Button>
    </XStack>
  </YStack>
);
