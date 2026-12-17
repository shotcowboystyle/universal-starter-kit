/**
 * The modal shell both native dialogs (image, link) share: a backdrop, a sheet,
 * a title, one URL input and a Cancel button, with the confirming buttons passed in.
 */

import { Button } from '@repo/forms';
import type { ReactNode } from 'react';
import { Modal, Pressable, StyleSheet } from 'react-native';
import { Input, Text, XStack, YStack } from 'tamagui';

import { t } from '../shared/t';

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheet: {},
});

export interface UrlDialogModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  placeholder: string;
  value: string;
  onChangeText: (value: string) => void;
  onSubmit: () => void;
  /** The buttons after Cancel. */
  children: ReactNode;
}

export const UrlDialogModal = ({
  open,
  onClose,
  title,
  placeholder,
  value,
  onChangeText,
  onSubmit,
  children,
}: UrlDialogModalProps) => (
  <Modal
    visible={open}
    transparent
    animationType="fade"
    onRequestClose={onClose}>
    <Pressable
      style={styles.backdrop}
      onPress={onClose}>
      <Pressable
        style={styles.sheet}
        onPress={(e) => {
          e.stopPropagation();
        }}>
        <YStack
          backgroundColor="$background"
          borderRadius="$4"
          padding="$4"
          gap="$3"
          minWidth={280}>
          <Text fontWeight="600">{title}</Text>
          <Input
            size="$3"
            placeholder={placeholder}
            value={value}
            onChangeText={onChangeText}
            onSubmitEditing={onSubmit}
            autoFocus
            autoCapitalize="none"
            keyboardType="url"
          />
          <XStack
            gap="$2"
            justifyContent="flex-end">
            <Button
              size="$2"
              onPress={onClose}
              aria-label={t('Cancel')}>
              {t('Cancel')}
            </Button>
            {children}
          </XStack>
        </YStack>
      </Pressable>
    </Pressable>
  </Modal>
);
