import { Text, View } from '@tamagui/core';
import type { ReactNode } from 'react';

/** A labelled form row. */
export const FormField = ({ label, children }: { label: string; children: ReactNode }) => (
  <View gap={8}>
    <Text
      fontSize={14}
      fontWeight="500"
      color="$mutedForeground">
      {label}
    </Text>
    {children}
  </View>
);
