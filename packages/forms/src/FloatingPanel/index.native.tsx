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

type TriggerA11y = FloatingPanelProps['triggerA11y'];

const triggerA11yProps = (a11y: TriggerA11y) => ({
  ...(isPresent(a11y?.label) ? { accessibilityLabel: a11y.label } : undefined),
  ...(isPresent(a11y?.value) ? { accessibilityValue: { text: a11y.value } } : undefined),
  ...(isPresent(a11y?.hint) ? { accessibilityHint: a11y.hint } : undefined),
});

/** Tap toggles; a ContextMenu long-press opens at the press point. */
const useTriggerHandlers = (open: boolean, onOpenChange: (open: boolean) => void, disabled = false) => {
  const [pressPoint, setPressPoint] = useState<PanelPoint | null>(null);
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
  return { pressPoint, handleTriggerPress, handleTriggerLongPress };
};

/**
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
const sheetHeights = (windowHeight: number, keyboardInset: number, topInset: number) => {
  const available = Math.max(0, windowHeight - keyboardInset);
  return {
    maxHeight: Math.max(
      minSheetHeight,
      Math.round(Math.min(windowHeight * sheetMaxHeightRatio, available - topInset - backdropStrip)),
    ),
    sheetBottomPadding: keyboardInset > 0 ? 8 : bottomInset,
  };
};

/**
 * A content-sized picker has exactly one useful resting height; only a sheet
 * that owns a scrollport can meaningfully sit half-open.
 */
const sheetDetents = (travel: number, ownsScrollport: boolean) => {
  if (!ownsScrollport) {
    return [travel];
  }
  const points = [travel, Math.round(travel * mediumDetent)].filter((h) => h >= Math.min(minSheetHeight, travel));
  return [...new Set(points)].toSorted((a, b) => b - a);
};

interface NativeTriggerProps {
  trigger: ReactNode;
  triggerEnd: ReactNode;
  contentSized: boolean;
  isContextMenu: boolean;
  disabled: boolean | undefined;
  open: boolean;
  triggerA11y: TriggerA11y;
  onPress: () => void;
  onLongPress: (event?: GestureResponderEvent) => void;
}

const NativeTrigger = ({
  trigger,
  triggerEnd,
  contentSized,
  isContextMenu,
  disabled,
  open,
  triggerA11y,
  onPress,
  onLongPress,
}: NativeTriggerProps) => (
  <RNView
    style={{
      flexDirection: 'row',
      alignItems: 'center',
      width: contentSized ? undefined : '100%',
    }}>
    <Pressable
      {...(isContextMenu ? { onLongPress, delayLongPress: 500 } : { onPress })}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, expanded: open }}
      {...triggerA11yProps(triggerA11y)}
      // Whole-field triggers stretch; composite adornments hug their
      // content so sibling inputs retain their editable space.
      style={{
        flex: contentSized ? undefined : 1,
        minWidth: 0,
        alignSelf: 'stretch',
        width: contentSized ? undefined : '100%',
        opacity: disabled ? 0.5 : 1,
      }}>
      {/* Own the hit target — see file header for why pointerEvents="none". */}
      <RNView
        pointerEvents="none"
        collapsable={false}
        style={{ width: contentSized ? undefined : '100%' }}>
        {trigger}
      </RNView>
    </Pressable>
    {triggerEnd}
  </RNView>
);

type DetentSheet = ReturnType<typeof useDetentSheet>;

interface BottomSheetProps {
  sheet: DetentSheet;
  header: ReactNode;
  content: ReactNode;
  maxHeight: number;
  sheetFill: boolean | undefined;
  sheetBottomPadding: number;
  framePadding: string;
  frameGap: string | undefined;
  keyboardInset: number;
  onBackdropPress: () => void;
  onEscape: () => void;
}

/**
 * A plain padded column, not KeyboardAvoidingView: inside a Modal the
 * latter pads the container while the sheet keeps its own fixed height,
 * so the sheet overflows off the TOP instead of shrinking.
 */
const BottomSheet = ({
  sheet,
  header,
  content,
  maxHeight,
  sheetFill,
  sheetBottomPadding,
  framePadding,
  frameGap,
  keyboardInset,
  onBackdropPress,
  onEscape,
}: BottomSheetProps) => {
  const { knobProps } = useResolvedKnobs();
  const { frameCap, onFrameLayout, panHandlers, translateY } = sheet;
  return (
    <RNView style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: keyboardInset }}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onBackdropPress}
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
          {...(sheetFill ? { height: maxHeight } : undefined)}
          paddingTop="$2"
          paddingBottom={sheetBottomPadding}
          // VoiceOver escape gesture (two-finger Z) dismisses the sheet.
          onAccessibilityEscape={onEscape}>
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
            {...(sheetFill ? { flex: 1, minHeight: 0 } : undefined)}>
            <Surface size="md">
              {header}
              {content}
            </Surface>
          </YStack>
        </YStack>
      </Animated.View>
    </RNView>
  );
};

interface NativeModalBodyProps {
  sheet: DetentSheet;
  pressPoint: PanelPoint | null;
  atPoint: boolean;
  header: ReactNode;
  children: ReactNode;
  content: ReactNode;
  sheetFill: boolean | undefined;
  geometry: SheetGeometry;
  onEscape: () => void;
}

const NativeModalBody = ({
  sheet,
  pressPoint,
  atPoint,
  header,
  children,
  content,
  sheetFill,
  geometry,
  onEscape,
}: NativeModalBodyProps) => {
  if (atPoint && pressPoint !== null) {
    return (
      <PointPanel
        key={`${pressPoint.x},${pressPoint.y}`}
        point={pressPoint}
        bounds={geometry.bounds}
        framePadding={geometry.framePadding}
        frameGap={geometry.frameGap}
        onBackdropPress={sheet.handleBackdropPress}
        onEscape={onEscape}>
        {header}
        {children}
      </PointPanel>
    );
  }
  return (
    <BottomSheet
      sheet={sheet}
      header={header}
      content={content}
      maxHeight={geometry.maxHeight}
      sheetFill={sheetFill}
      sheetBottomPadding={geometry.sheetBottomPadding}
      framePadding={geometry.framePadding}
      frameGap={geometry.frameGap}
      keyboardInset={geometry.keyboardInset}
      onBackdropPress={sheet.handleBackdropPress}
      onEscape={onEscape}
    />
  );
};

interface SafeAreaEdges {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

const NO_INSETS: SafeAreaEdges = { top: 0, left: 0, right: 0, bottom: 0 };

const useSafeAreaEdges = (): SafeAreaEdges =>
  useContext(SafeAreaInsetsContext) ?? initialWindowMetrics?.insets ?? NO_INSETS;

/** The viewport the point panel may occupy: inside the safe area, above the keyboard, with the viewport padding. */
const pointBounds = (insets: SafeAreaEdges, window: { width: number; height: number }, keyboardInset: number) => ({
  top: insets.top + panelViewportPadding,
  left: insets.left + panelViewportPadding,
  right: window.width - insets.right - panelViewportPadding,
  bottom: window.height - Math.max(insets.bottom, keyboardInset) - panelViewportPadding,
});

const framePaddingFor = (
  knobProps: ReturnType<typeof useResolvedKnobs>['knobProps'],
  contentPadding: FloatingPanelProps['contentPadding'],
): { framePadding: string; frameGap?: string } =>
  contentPadding === 'none'
    ? { framePadding: '$0' }
    : { framePadding: knobProps.panelPadding.padding, frameGap: knobProps.gapLg.gap };

/** Everything the sheet and point panel measure from the window, keyboard, safe area and padding knobs. */
const useSheetGeometry = (contentPadding: FloatingPanelProps['contentPadding']) => {
  const { knobProps } = useResolvedKnobs();
  const window = useWindowDimensions();
  // The sheet must end ABOVE the keyboard, not run under it.
  const keyboardInset = useKeyboardInset();
  const safeArea = useSafeAreaEdges();
  return {
    windowWidth: window.width,
    keyboardInset,
    ...framePaddingFor(knobProps, contentPadding),
    ...sheetHeights(window.height, keyboardInset, safeArea.top),
    bounds: pointBounds(safeArea, window, keyboardInset),
  };
};

type SheetGeometry = ReturnType<typeof useSheetGeometry>;

interface PanelScrollProps {
  sheetFill: boolean | undefined;
  scrollViewProps: FloatingPanelProps['scrollViewProps'];
  children: ReactNode;
}

const PanelScroll = ({ sheetFill, scrollViewProps, children }: PanelScrollProps) => (
  <RNScrollView
    // sheetFill: the list scrollport fills the fixed-height sheet; default:
    // content-sized (flexGrow 0) so small pickers hug their content.
    style={sheetFill ? { flexGrow: 1, flexShrink: 1 } : { flexGrow: 0 }}
    keyboardShouldPersistTaps="handled"
    {...scrollViewProps}>
    {children}
  </RNScrollView>
);

export const FloatingPanel = (props: FloatingPanelProps) => {
  const {
    open,
    onOpenChange,
    onNativeShow,
    trigger,
    triggerEnd,
    triggerSizing = 'stretch',
    children,
    scrollable,
    disabled,
    contentPadding,
    header,
    scrollViewProps,
    triggerA11y,
    sheetFill,
    openOn = 'press',
  } = props;
  const geometry = useSheetGeometry(contentPadding ?? 'default');
  const close = useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);
  const { pressPoint, handleTriggerPress, handleTriggerLongPress } = useTriggerHandlers(open, onOpenChange, disabled);
  const isContextMenu = openOn === 'contextmenu';
  const atPoint = isContextMenu && pressPoint !== null && geometry.windowWidth > OVERLAY_BREAKPOINT;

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
  const ownsScrollport = scrollable === true || sheetFill === true;
  const getDetents = useCallback((travel: number) => sheetDetents(travel, ownsScrollport), [ownsScrollport]);
  const sheet = useDetentSheet({
    open,
    onClose: close,
    maxHeight: geometry.maxHeight,
    getDetents,
    parkedAt: FAR_OFFSCREEN,
  });
  const content = scrollable ? (
    <PanelScroll
      sheetFill={sheetFill}
      scrollViewProps={scrollViewProps}>
      {children}
    </PanelScroll>
  ) : (
    children
  );
  const onShow = () => {
    if (!sheet.activeRef.current) {
      return;
    }
    sheet.enter();
    onNativeShow?.();
  };

  return (
    <>
      <NativeTrigger
        trigger={trigger}
        triggerEnd={triggerEnd}
        contentSized={triggerSizing === 'content'}
        isContextMenu={isContextMenu}
        disabled={disabled}
        open={open}
        triggerA11y={triggerA11y}
        onPress={handleTriggerPress}
        onLongPress={handleTriggerLongPress}
      />
      <Modal
        visible={open}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={close}
        onShow={onShow}>
        <NativeModalBody
          sheet={sheet}
          pressPoint={pressPoint}
          atPoint={atPoint}
          header={header}
          content={content}
          sheetFill={sheetFill}
          geometry={geometry}
          onEscape={close}>
          {children}
        </NativeModalBody>
      </Modal>
    </>
  );
};
