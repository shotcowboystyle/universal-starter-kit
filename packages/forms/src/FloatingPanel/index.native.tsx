/**
 * FloatingPanel (native) — React Native Modal bottom sheet.
 *
 * The web implementation (./index.tsx) anchors a floating-ui panel to the
 * trigger and falls back to a Tamagui `Sheet modal` on small viewports and
 * native. On device (Expo Go, tamagui 2.0.0-rc.41) the modal Sheet's
 * portal/animation machinery never presents — tapping a Select or Date
 * trigger flips `open` and nothing appears. This native variant swaps the
 * overlay for a core React Native `Modal`, which is a native view-controller
 * presentation: no portal host, no animation driver, no DOM measurement.
 *
 * Same public API as ./index.tsx. Web bundles never load this file
 * (tamagui-build emits it only into the *.native.js outputs).
 *
 * Semantics preserved from the sheet path:
 * - tap trigger → sheet slides up from the bottom (full width, themed
 *   surface, drag-handle affordance, safe-area padding)
 * - selecting a value commits (the field's own onValueChange) and the field
 *   closes the panel
 * - backdrop tap and the Android back button dismiss WITHOUT committing
 *
 * Entrance / driver notes:
 * - The slide-in is driven by an EFFECT on `open`, not by `Modal.onShow`
 *   alone. `onShow` still fires it (it is the better moment when it arrives)
 *   but it is one of two triggers, guarded to run once per present. A sheet
 *   whose only path onto the screen is a native presentation callback is a
 *   sheet that is off-screen whenever that callback does not arrive.
 * - Every animation inside the Modal uses the JS driver. On the New
 *   Architecture a native-driven Animated node inside a core RN `Modal`
 *   never advances: `setValue` still paints (the node is updated through the
 *   view's props), but `Animated.timing(...).start()` moves nothing. That
 *   left the sheet parked at `travel` — exactly one sheet-height BELOW its
 *   resting place, every row present in the a11y tree and none of them on
 *   screen. The drag path already used JS `setValue`, so this also stops the
 *   drag and the settle from fighting over two drivers.
 *
 * Hit-testing / open-race notes:
 * - Fabric + Tamagui XGroup steal the responder without firing onPress, so
 *   this Pressable owns the open gesture and forces pointerEvents="none" on
 *   the trigger tree. Interactive siblings (clear) MUST use `triggerEnd`.
 * - If both this Pressable and a child onPress toggle `open` in the same
 *   gesture, React batches setOpen(true) then setOpen(prev => !prev) → false
 *   and the sheet never appears. Fields should not also toggle open on native.
 * - Opening a Modal under the same finger can synthesize a backdrop press;
 *   backdrop dismiss is armed a short delay after the present begins.
 *
 * ContextMenu (`openOn="contextmenu"`): long-press opens it. On a window wider
 * than OVERLAY_BREAKPOINT (a tablet) it opens at the long-press point, the
 * same free overlay the web draws at the pointer; a phone keeps the sheet,
 * as web does at ≤640.
 */

import { OVERLAY_BREAKPOINT, Surface, useResolvedKnobs } from '@repo/theme';
import { useCallback, useContext, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Animated,
  I18nManager,
  Modal,
  Platform,
  Pressable,
  ScrollView as RNScrollView,
  StyleSheet,
  useWindowDimensions,
  View as RNView,
} from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import { SafeAreaInsetsContext, initialWindowMetrics } from 'react-native-safe-area-context';
import { View, YStack } from 'tamagui';

import { t } from '../shared/t';
import { FAR_OFFSCREEN, useDetentSheet } from '../shared/use-detent-sheet';
import { useKeyboardInset } from '../shared/use-keyboard-inset';

import { placeAtPoint } from './point-anchor';
import type { PanelBounds, PanelPoint } from './point-anchor';
import { panelViewportPadding } from './use-floating-panel';

import type { FloatingPanelProps } from './index';

// Re-export the hook + constants so Select / Combobox / external consumers
// resolve identically on native (their floating cores are unused on device
// but must still import cleanly).
export {
  useFloatingPanel,
  panelAnimationDuration,
  panelGrowDuration,
  panelTransition,
  panelViewportPadding,
} from './use-floating-panel';
export type { UseFloatingPanelOptions, UseFloatingPanelReturn } from './use-floating-panel';
export type { FloatingPanelProps } from './index';
export { floatingPanelActionProps, isNestedPanelAction } from './nested-action';

/** Native never has a >sm web viewport; AdaptivePopup uses this to pick Sheet mode. */
export const useViewportGtSm = () => false;

const sheetMaxHeightRatio = 0.85;
// Home-indicator / gesture-bar clearance.
const bottomInset = Platform.OS === 'ios' ? 24 : 16;
// Backdrop left visible above the sheet: the scrim has to stay tappable, and a
// sheet flush with the status bar reads as a page, not a sheet.
const backdropStrip = 48;
// Never collapse to nothing on a landscape phone with the keyboard up.
const minSheetHeight = 180;
// Half-open detent for a sheet that owns a scrollport, as a fraction of its
// full height. The web path hands Tamagui's Sheet [92, 50, 25]; on a phone one
// intermediate stop is the only one worth having.
const mediumDetent = 0.55;

/**
 * The menu at the long-press point: measured once per open at its natural
 * size, then placed by the same rule as the web pointer menu. Later layouts
 * are its own capped height and must not re-decide the side it opened on.
 */
const PointPanel = ({
  point,
  bounds,
  framePadding,
  frameGap,
  onBackdropPress,
  onEscape,
  children,
}: {
  point: PanelPoint;
  bounds: PanelBounds;
  framePadding: string;
  frameGap: string | undefined;
  onBackdropPress: () => void;
  onEscape: () => void;
  children: ReactNode;
}) => {
  const { knobProps } = useResolvedKnobs();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const placement = size
    ? placeAtPoint({
        point,
        width: size.width,
        height: size.height,
        bounds,
        rtl: I18nManager.isRTL,
      })
    : null;
  return (
    <RNView style={StyleSheet.absoluteFill}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onBackdropPress}
        accessibilityRole="button"
        accessibilityLabel={t('Close')}
      />
      <RNView
        testID="floating-panel-point"
        onLayout={(e) => {
          if (size) {
            return;
          }
          const { width, height } = e.nativeEvent.layout;
          if (width > 0 && height > 0) {
            setSize({ width, height });
          }
        }}
        style={{
          position: 'absolute',
          left: placement?.left ?? bounds.left,
          top: placement?.top ?? bounds.top,
          maxWidth: bounds.right - bounds.left,
          maxHeight: placement?.maxHeight ?? bounds.bottom - bounds.top,
          opacity: placement ? 1 : 0,
        }}>
        <YStack
          {...knobProps.elevatedSurface}
          padding={framePadding}
          gap={frameGap}
          flexShrink={1}
          minHeight={0}
          onAccessibilityEscape={onEscape}>
          <RNScrollView
            style={{ flexGrow: 0, flexShrink: 1 }}
            keyboardShouldPersistTaps="handled">
            {children}
          </RNScrollView>
        </YStack>
      </RNView>
    </RNView>
  );
};

const isPresent = (value: string | undefined): value is string => value !== undefined && value !== '';

// oxlint-disable-next-line eslint/complexity -- one component owns the sheet's shared animation refs; splitting would thread them through props
export const FloatingPanel = ({
  open,
  onOpenChange,
  onNativeShow,
  trigger,
  triggerEnd,
  triggerSizing = 'stretch',
  children,
  scrollable,
  disabled,
  contentPadding = 'default',
  header,
  scrollViewProps,
  triggerA11y,
  sheetFill,
  openOn = 'press',
}: FloatingPanelProps) => {
  const { knobProps } = useResolvedKnobs();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  // The sheet must end ABOVE the keyboard, not run under it.
  const keyboardInset = useKeyboardInset();
  const safeArea = useContext(SafeAreaInsetsContext) ?? initialWindowMetrics?.insets;
  const topInset = safeArea?.top ?? 0;
  const [pressPoint, setPressPoint] = useState<PanelPoint | null>(null);
  const close = useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);
  const handleTriggerPress = useCallback(() => {
    if (!disabled) {
      onOpenChange(!open);
    }
  }, [disabled, onOpenChange, open]);
  const handleTriggerLongPress = useCallback(
    (event?: GestureResponderEvent) => {
      if (disabled) {
        return;
      }
      const { pageX, pageY } = event?.nativeEvent ?? {};
      setPressPoint(pageX !== undefined && pageY !== undefined ? { x: pageX, y: pageY } : null);
      onOpenChange(true);
    },
    [disabled, onOpenChange],
  );
  const isContextMenu = openOn === 'contextmenu';
  const atPoint = isContextMenu && pressPoint !== null && windowWidth > OVERLAY_BREAKPOINT;

  const framePadding = contentPadding === 'none' ? '$0' : knobProps.panelPadding.padding;
  const frameGap = contentPadding === 'none' ? undefined : knobProps.gapLg.gap;
  /*
   * Two numbers, both of which have to know about the keyboard:
   *
   *   - the sheet may never be taller than the space between the status bar
   *     and the keyboard, less a strip of backdrop so it still reads as a sheet
   *     and the scrim stays tappable. Without this the frame extends under the
   *     keyboard, the last row is clipped mid-glyph, and the rounded top edge
   *     is drawn over the autocomplete suggestion strip.
   *   - the bottom padding is home-indicator clearance. The keyboard already
   *     covers the home indicator, so keeping 24pt there just wastes a row.
   */
  const available = Math.max(0, windowHeight - keyboardInset);
  const maxHeight = Math.max(
    minSheetHeight,
    Math.round(Math.min(windowHeight * sheetMaxHeightRatio, available - topInset - backdropStrip)),
  );
  const sheetBottomPadding = keyboardInset > 0 ? 8 : bottomInset;

  /*
   * Drag and detents.
   *
   * The web path hands Tamagui's Sheet `snapPoints={[92, 50, 25]}`. This
   * native path is a hand-rolled RN Modal and never had any of it, so on
   * device the sheet was open-or-closed and the grab handle was decoration.
   *
   * PanResponder, not react-native-gesture-handler: gesture-handler is not a
   * dependency of this package, and inside a core RN `Modal` its gestures
   * need their OWN GestureHandlerRootView within the modal to fire at all.
   * Core PanResponder has neither problem.
   *
   * Geometry: `translateY` measures DOWN from fully-expanded, so 0 is the
   * sheet at full height and `travel` is fully off-screen. A detent is a
   * visible height; its resting translate is `travel - height`.
   */
  const getDetents = useCallback(
    (travel: number) => {
      // A content-sized picker has exactly one useful resting height; only a sheet
      // that owns a scrollport can meaningfully sit half-open.
      if (!scrollable && !sheetFill) {
        return [travel];
      }
      const points = [travel, Math.round(travel * mediumDetent)].filter((h) => h >= Math.min(minSheetHeight, travel));
      return [...new Set(points)].toSorted((a, b) => b - a);
    },
    [scrollable, sheetFill],
  );
  const { activeRef, enter, frameCap, handleBackdropPress, onFrameLayout, panHandlers, translateY } = useDetentSheet({
    open,
    onClose: close,
    maxHeight,
    getDetents,
    parkedAt: FAR_OFFSCREEN,
  });

  const sheetFrameSizing = sheetFill ? { height: maxHeight } : undefined;
  const sheetBodySizing = sheetFill ? { flex: 1, minHeight: 0 } : undefined;

  const content = scrollable ? (
    <RNScrollView
      // sheetFill: the list scrollport fills the fixed-height sheet; default:
      // content-sized (flexGrow 0) so small pickers hug their content.
      style={sheetFill ? { flexGrow: 1, flexShrink: 1 } : { flexGrow: 0 }}
      keyboardShouldPersistTaps="handled"
      {...scrollViewProps}>
      {children}
    </RNScrollView>
  ) : (
    children
  );

  return (
    <>
      <RNView
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          width: triggerSizing === 'content' ? undefined : '100%',
        }}>
        <Pressable
          {...(isContextMenu
            ? { onLongPress: handleTriggerLongPress, delayLongPress: 500 }
            : { onPress: handleTriggerPress })}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!disabled, expanded: open }}
          {...(isPresent(triggerA11y?.label) ? { accessibilityLabel: triggerA11y.label } : undefined)}
          {...(isPresent(triggerA11y?.value) ? { accessibilityValue: { text: triggerA11y.value } } : undefined)}
          {...(isPresent(triggerA11y?.hint) ? { accessibilityHint: triggerA11y.hint } : undefined)}
          // Whole-field triggers stretch; composite adornments hug their
          // content so sibling inputs retain their editable space.
          style={{
            flex: triggerSizing === 'content' ? undefined : 1,
            minWidth: 0,
            alignSelf: 'stretch',
            width: triggerSizing === 'content' ? undefined : '100%',
            opacity: disabled ? 0.5 : 1,
          }}>
          {/* Own the hit target — see file header for why pointerEvents="none". */}
          <RNView
            pointerEvents="none"
            collapsable={false}
            style={{ width: triggerSizing === 'content' ? undefined : '100%' }}>
            {trigger}
          </RNView>
        </Pressable>
        {triggerEnd}
      </RNView>
      <Modal
        visible={open}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={close}
        onShow={() => {
          if (!activeRef.current) {
            return;
          }
          enter();
          onNativeShow?.();
        }}>
        {atPoint && pressPoint !== null ? (
          <PointPanel
            key={`${pressPoint.x},${pressPoint.y}`}
            point={pressPoint}
            bounds={{
              top: topInset + panelViewportPadding,
              left: (safeArea?.left ?? 0) + panelViewportPadding,
              right: windowWidth - (safeArea?.right ?? 0) - panelViewportPadding,
              bottom: windowHeight - Math.max(safeArea?.bottom ?? 0, keyboardInset) - panelViewportPadding,
            }}
            framePadding={framePadding}
            frameGap={frameGap}
            onBackdropPress={handleBackdropPress}
            onEscape={close}>
            {header}
            {children}
          </PointPanel>
        ) : (
          /*
          A plain padded column, not KeyboardAvoidingView: inside a Modal the
          latter pads the container while the sheet keeps its own fixed height,
          so the sheet overflows off the TOP instead of shrinking.
        */
          <RNView style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: keyboardInset }}>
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
            {/*
            Sheet sits above the absoluteFill backdrop in z-order (later sibling).
            Do NOT claim the responder on a wrapper here — that steals presses
            from option rows / calendar days and blocks commit.
          */}
            <Animated.View
              testID="floating-panel-sheet"
              onLayout={onFrameLayout}
              style={{
                // A flex child defaults to flexShrink 0, so without this
                // the sheet cannot give way to the keyboard at all.
                flexShrink: 1,
                minHeight: 0,
                maxHeight: frameCap,
                transform: [{ translateY }],
              }}>
              <YStack
                {...knobProps.elevatedSurface}
                borderBottomLeftRadius={0}
                borderBottomRightRadius={0}
                maxHeight={maxHeight}
                flexShrink={1}
                minHeight={0}
                // sheetFill opens at full sheet height (flexShrink keeps the
                // keyboard from pushing the top of the sheet off-screen).
                {...sheetFrameSizing}
                paddingTop="$2"
                paddingBottom={sheetBottomPadding}
                // VoiceOver escape gesture (two-finger Z) dismisses the sheet.
                onAccessibilityEscape={close}>
                {/*
                The grab ZONE, not just the 4pt pill: a 4pt tall target is
                unhittable. The gesture lives here rather than on the whole
                sheet so it never fights the ScrollView inside it, which is the
                same division iOS uses.
              */}
                <RNView
                  {...panHandlers}
                  accessibilityRole="adjustable"
                  accessibilityLabel={t('Drag to resize')}
                  style={{
                    alignSelf: 'stretch',
                    alignItems: 'center',
                    paddingTop: 4,
                    paddingBottom: 12,
                  }}>
                  <View
                    width={40}
                    height={4}
                    borderRadius={2}
                    backgroundColor="$color8"
                  />
                </RNView>
                <YStack
                  padding={framePadding}
                  gap={frameGap}
                  flexShrink={1}
                  {...sheetBodySizing}>
                  <Surface size="md">
                    {header}
                    {content}
                  </Surface>
                </YStack>
              </YStack>
            </Animated.View>
          </RNView>
        )}
      </Modal>
    </>
  );
};
