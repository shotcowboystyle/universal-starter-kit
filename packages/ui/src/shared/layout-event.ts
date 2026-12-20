import type { RNViewProps } from '@tamagui/core';

/** The event a Tamagui v3 View passes to `onLayout` (react-native's LayoutChangeEvent shape). */
export type ViewLayoutEvent = Parameters<NonNullable<RNViewProps['onLayout']>>[0];
