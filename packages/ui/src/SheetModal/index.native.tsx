/**
 * SheetModal (native) — React Native Modal bottom sheet.
 *
 * Web twin (./index.tsx) is a tamagui `Sheet modal`. On device (Expo Go,
 * tamagui 2.0.0-rc.41) that Sheet never (re)presents from a trigger tap.
 * This twin uses a core RN `Modal` — same workaround as FloatingPanel.
 *
 * Apple / gorhom anatomy: grabber, themed surface, top-only radius, backdrop
 * tap + Android back + VoiceOver escape dismiss, keyboard avoiding, content
 * height with a large-detent cap. The frame is not a control.
 */

import { useDetentSheet } from '@repo/forms';
import { useResolvedKnobs } from '@repo/theme';
import { useCallback, useContext } from 'react';
import type { ReactNode } from 'react';
import {
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView as RNScrollView,
  StyleSheet,
  View as RNView,
  useWindowDimensions,
} from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import { SafeAreaInsetsContext, initialWindowMetrics } from 'react-native-safe-area-context';
import { View, YStack } from 'tamagui';

import { useTranslation } from '../shared/i18n';
import { useKeyboardInset } from '../shared/use-keyboard-inset';
import { DialogRegionContext } from '../surfaces';

import { minSheetHeight, resolveSheetDetents } from './detents';

import type { SheetModalProps } from './index';

export type { SheetModalProps } from './index';

const sheetMaxHeightRatio = 0.85;
const bottomInset = Platform.OS === 'ios' ? 24 : 16;
// Backdrop left visible above the sheet, so the scrim stays tappable.
const backdropStrip = 48;
const IN_DIALOG_REGION = { inDialogRegion: true } as const;
/*
 * Fill: an owned viewport bootstraps from zero unless EVERY link
 * between the capped frame and the body gives way at once — frame height,
 * surface, padded stack, body slot. Opening only the outer one keeps the
 * measured-zero failure, so these are applied together or not at all.
 */
const fillSlot = { flex: 1, minHeight: 0 } as const;
const nonShrinking = { flexShrink: 0 } as const;
/*
 * The Modal is its own native window, yet its touch events bubble
 * through the React tree to whatever rendered it. A screen ScrollView there
 * marks itself touching, takes the responder on the first scroll of a list
 * in the sheet, and blurs the focused input on release.
 */
const stopAtModal = (event: GestureResponderEvent) => {
  event.stopPropagation();
};

/** Sheet height cap: ends above the keyboard and below the status bar, with a strip of backdrop still showing. */
const useSheetFrame = () => {
  const { height: windowHeight } = useWindowDimensions();
  const keyboardInset = useKeyboardInset();
  const topInset = useContext(SafeAreaInsetsContext)?.top ?? initialWindowMetrics?.insets.top ?? 0;
  const available = Math.max(0, windowHeight - keyboardInset);
  const maxHeight = Math.max(
    minSheetHeight,
    Math.round(Math.min(windowHeight * sheetMaxHeightRatio, available - topInset - backdropStrip)),
  );
  return { maxHeight, keyboardInset };
};

// oxlint-disable-next-line typescript/promise-function-async -- ReactNode admits Promise in React 19 types; this is a synchronous render-time pick, never awaited
const SheetScroll = ({
  scrollable,
  style,
  children,
}: {
  scrollable: boolean | undefined;
  style: typeof fillSlot | { flexGrow: number };
  children: ReactNode;
}) =>
  scrollable ? (
    <RNScrollView
      testID="sheet-modal-scroll"
      style={style}
      keyboardShouldPersistTaps="handled">
      {children}
    </RNScrollView>
  ) : (
    children
  );

const SheetBody = ({
  fill,
  header,
  scrollable,
  children,
}: {
  fill: boolean;
  header: ReactNode;
  scrollable: boolean | undefined;
  children: ReactNode;
}) => {
  const hasHeader = Boolean(header);
  if (!fill) {
    return (
      <>
        {header}
        <SheetScroll
          scrollable={scrollable}
          style={{ flexGrow: 0 }}>
          {children}
        </SheetScroll>
      </>
    );
  }
  return (
    <>
      {hasHeader ? <RNView style={nonShrinking}>{header}</RNView> : null}
      <RNView
        testID="sheet-modal-body"
        style={fillSlot}>
        <SheetScroll
          scrollable={scrollable}
          style={fillSlot}>
          {children}
        </SheetScroll>
      </RNView>
    </>
  );
};

export const SheetModal = (allProps: SheetModalProps) => {
  const { open, onOpenChange, children, header, snapPoint, scrollable, fill = false } = allProps;
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  const { maxHeight, keyboardInset } = useSheetFrame();

  const close = useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  /*
   * Drag and detents, the same machinery as FloatingPanel so the two
   * native sheets behave identically under a finger.
   *
   * PanResponder rather than react-native-gesture-handler: gesture-handler
   * gestures inside a core RN Modal need their own GestureHandlerRootView
   * within the modal before they fire at all.
   *
   * translateY measures DOWN from fully-expanded: 0 is the sheet at full
   * height, `travel` is fully off-screen.
   *
   * The detent heights themselves live in ./detents.ts, pure, so the geometry
   * is specced without a native renderer. An earlier rewrite rebuilt this
   * block from a stale copy and silently dropped the `snapPoint` push,
   * leaving the prop declared, documented and passed by four callers while
   * doing nothing on device. Keep the math in one place so a rewrite of the
   * animation cannot take the geometry with it again.
   */
  const getDetents = useCallback(
    (travel: number) => resolveSheetDetents({ travel, scrollable, snapPoint }),
    [scrollable, snapPoint],
  );
  const { enter, frameCap, handleBackdropPress, onFrameLayout, panHandlers, translateY } = useDetentSheet({
    open,
    onClose: close,
    maxHeight,
    getDetents,
  });

  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={close}
      onShow={enter}>
      <RNView
        style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: keyboardInset }}
        onTouchStart={stopAtModal}
        onTouchMove={stopAtModal}
        onTouchEnd={stopAtModal}
        onTouchCancel={stopAtModal}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleBackdropPress}
          accessibilityRole="button"
          accessibilityLabel={t('Close')}>
          <View
            flex={1}
            backgroundColor="$shadow6"
          />
        </Pressable>
        <Animated.View
          onLayout={onFrameLayout}
          testID="sheet-modal-frame"
          style={{
            // Flex children default to flexShrink 0, so without this
            // the sheet cannot give way to the keyboard.
            flexShrink: 1,
            minHeight: 0,
            maxHeight: frameCap,
            // The cap is already keyboard- and window-aware; fill only asks
            // for it as a definite height rather than an upper bound.
            ...(fill ? { height: frameCap } : null),
            transform: [{ translateY }],
          }}>
          <YStack
            testID="sheet-modal-surface"
            {...knobProps.surface}
            {...knobProps.borderRadius}
            borderBottomLeftRadius={0}
            borderBottomRightRadius={0}
            elevation={knobProps.elevation}
            maxHeight={maxHeight}
            flexShrink={1}
            minHeight={0}
            {...(fill ? fillSlot : null)}
            paddingTop="$2"
            paddingBottom={keyboardInset > 0 ? 8 : bottomInset}
            overflow="hidden"
            // No focus or press pseudo on this surface: on native tamagui
            // turns one into a touch-responder claim, and a responder here
            // takes every drag from the ScrollView inside.
            accessibilityViewIsModal
            onAccessibilityEscape={close}>
            {/*
              The grabber is the grab ZONE, not the 5pt pill inside it. The
              frame is not a control; the grabber is the one part of
              it that is, so it is the only thing that takes the gesture, and
              it never fights the ScrollView below.
            */}
            <RNView
              {...panHandlers}
              accessibilityRole="adjustable"
              accessibilityLabel={t('Drag to resize')}
              testID="sheet-modal-grabber"
              style={{
                alignSelf: 'stretch',
                alignItems: 'center',
                paddingTop: 3,
                paddingBottom: 11,
                ...(fill ? nonShrinking : null),
              }}>
              <View
                width={36}
                height={5}
                borderRadius={100}
                backgroundColor="$color8"
                opacity={0.45}
                accessible={false}
              />
            </RNView>
            <DialogRegionContext.Provider value={IN_DIALOG_REGION}>
              <YStack
                testID="sheet-modal-content"
                padding={knobProps.panelPadding.padding}
                gap={knobProps.gap.gap}
                flexShrink={1}
                {...(fill ? fillSlot : null)}>
                <SheetBody
                  fill={fill}
                  header={header}
                  scrollable={scrollable}>
                  {children}
                </SheetBody>
              </YStack>
            </DialogRegionContext.Provider>
          </YStack>
        </Animated.View>
      </RNView>
    </Modal>
  );
};
