import { forwardRef } from 'react';
import { ScrollView as RNScrollView } from 'react-native';
import type { ScrollViewProps as RNScrollViewProps } from 'react-native';
import { createStyledHOC, styled, useStyle } from 'tamagui';
import type { ScrollView as TamaguiScrollView } from 'tamagui';

export type { ScrollViewProps } from 'tamagui';

// tamagui (2.7.6, kept for 3.x until re-verified) drops every key in helpers/webPropsToSkip.native (onScroll is
// one) before a non-HOC styled component reaches its host, so its own
// styled(RN ScrollView) never delivers onScroll. The handler rides
// past getSplitStyles under another name and is restored at the RN boundary.
// Drop this file once tamagui forwards onScroll on native; the upstream
// control in ScrollView.native.spec.tsx fails when it does.

type ScrollHandler = RNScrollViewProps['onScroll'];

// v3 dropped styled()'s `accept` config: contentContainerStyle is resolved
// here with useStyle, the same way tamagui's own native ScrollView does.
const ScrollHost = forwardRef<
  RNScrollView,
  Omit<RNScrollViewProps, 'contentContainerStyle'> & {
    scrollHandler?: ScrollHandler;
    contentContainerStyle?: Parameters<typeof useStyle>[0];
  }
>(function ScrollHost({ scrollHandler, contentContainerStyle, ...props }, ref) {
  return (
    <RNScrollView
      ref={ref}
      {...props}
      // SAFETY: useStyle is typed TextStyle; a resolved container style is a ViewStyle subset at runtime
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- tamagui types useStyle's output as TextStyle
      contentContainerStyle={useStyle(contentContainerStyle) as RNScrollViewProps['contentContainerStyle']}
      onScroll={scrollHandler}
    />
  );
});

const ScrollFrame = styled(
  ScrollHost,
  {
    displayName: 'ScrollView',
    scrollEnabled: true,
    // At RN's "never" a ScrollView claims, in the capture phase, the
    // first tap on any descendant while the keyboard is up, and a native
    // sheet's rows are React descendants of the screen that opened it.
    keyboardShouldPersistTaps: 'handled',
    variants: {
      fullscreen: {
        true: { position: 'absolute', inset: 0 },
      },
    } as const,
  },
  { neverFlatten: true },
);

// SAFETY: ScrollFrame wraps RN ScrollView, whose props and ref are what tamagui's ScrollView exposes on native; only the handler name differs internally.
// oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- the createStyledHOC result is structurally the public tamagui ScrollView but not provably assignable (TamaDefer generics)
export const ScrollView = createStyledHOC(ScrollFrame, function ScrollView({ onScroll, ...props }, ref) {
  return (
    <ScrollFrame
      ref={ref}
      {...props}
      scrollHandler={onScroll}
    />
  );
}) as unknown as typeof TamaguiScrollView;
