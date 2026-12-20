import { Text } from '@tamagui/core';
import { Pressable } from 'react-native';

export const renderHeaderLeft = (label: string, onCancel: () => void) => (
  <Pressable onPress={onCancel}>
    <Text
      fontWeight="500"
      color="primary">
      {label}
    </Text>
  </Pressable>
);

export const renderHeaderRight = (label: string, isPending: boolean, onPress: () => void) => (
  <Pressable
    onPress={onPress}
    disabled={isPending}>
    <Text
      fontWeight="600"
      color={`${isPending ? "mutedForeground" : "primary"}`}>
      {label}
    </Text>
  </Pressable>
);
