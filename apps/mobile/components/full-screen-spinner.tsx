import { View } from '@tamagui/core';
import { ActivityIndicator } from 'react-native';

export const FullScreenSpinner = () => (
  <View
    flex={1}
    alignItems="center"
    justifyContent="center"
    backgroundColor="$background">
    <ActivityIndicator size="large" />
  </View>
);
