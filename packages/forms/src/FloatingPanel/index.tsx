import type { useInteractions } from '@floating-ui/react';
import { OVERLAY_BREAKPOINT, useResolvedKnobs, wasKeyboardFocus, ensureKeyboardModalityTracking } from '@repo/theme';
import type { ComponentProps, ReactNode, RefObject } from 'react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ScrollViewProps } from 'react-native';
import { isWeb, Sheet, View } from 'tamagui';
import type { TamaguiElement } from 'tamagui';

import { useReturnFocusOnClose, useSheetModalFocus } from '../shared/focus-management';
import { useSheetEscapeDismiss } from '../shared/use-sheet-escape-dismiss';
import { zIndex } from '../shared/z-index';

import { isNestedPanelAction } from './nested-action';
import type { PanelActionEvent } from './nested-action';
import { PanelPortal } from './PanelPortal';
import { useFloatingPanel } from './use-floating-panel';
import type { PanelWidthMode } from './use-floating-panel';
import { useOverlayRefs, usePanelInteractions, usePanelScrollHandler, useRepositionOverlay } from './web-panel-hooks';
import type { OverlayRefs } from './web-panel-hooks';
import { noop, PANEL_FOCUSABLE, panelChromeFocus, PanelSurface } from './web-panel-parts';

export { floatingPanelActionProps, isNestedPanelAction } from './nested-action';

// Re-export hook for Select / Combobox / external consumers
export {
  useFloatingPanel,
  panelAnimationDuration,
  panelGrowDuration,
  panelTransition,
  panelViewportPadding,
  panelAnchorOffset,
  resolvePanelWidthMode,
} from './use-floating-panel';
export type { PanelWidthMode, UseFloatingPanelOptions, UseFloatingPanelReturn } from './use-floating-panel';

// ── Types ─────────────────────────────────────────────────────

export interface FloatingPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Native only: the modal is presented and its inputs can receive focus. */
  onNativeShow?: () => void;
  /** Suppress delayed trigger focus when a consumer handles close focus itself. Web only. */
  skipReturnFocusRef?: RefObject<boolean>;
  trigger: ReactNode;
  /**
   * Optional control rendered beside the trigger but OUTSIDE the native press
   * capture (e.g. DatePicker/ColorPicker clear). On native the trigger subtree
   * uses pointerEvents="none" so XGroup cannot steal the open gesture; anything
   * that must keep its own onPress belongs here.
   */
  triggerEnd?: ReactNode;
  children: ReactNode;
  /**
   * Wrap children in Sheet.ScrollView / RN ScrollView. For list overflow
   * (Select / Combobox option lists), not gesture editors (ColorPicker,
   * DatePicker, TimePicker, DatetimePicker, maps, signature). Gesture
   * surfaces must not sit in a scrollport: a hue, date-wheel, map,
   * or signature drag otherwise scrolls the sheet instead of driving the
   * control. If a picker is taller than the sheet it overflows — acceptable;
   * overflow/scroll is for non-interactive lists.
   */
  scrollable?: boolean;
  disabled?: boolean;
  /**
   * Force Sheet mode (slide-up panel) even on desktop.
   * When undefined: Sheet on native and below `$sm` (viewport < 640,
   * OVERLAY_BREAKPOINT), floating panel from `$sm` up.
   */
  sheet?: boolean;
  /**
   * Sizing mode for the web floating panel.
   * - `"grow"` (default): opens from the trigger to the nearest viewport
   *    edge, then grows as the user scrolls.
   * - `"fill"`: opens at the maximum available viewport size immediately.
   *    If content is smaller it shrinks to fit (same as "grow" visually).
   */
  sizing?: 'grow' | 'fill';
  /**
   * How the panel's width relates to the trigger it opened from.
   * `"fit-content"` ignores the trigger, `"match-trigger"` is the trigger's
   * width exactly, `"at-least-trigger"` (default) is max(trigger, content).
   * A panel narrower than the control you clicked is not reachable, so
   * anything opened from a field-shaped trigger takes the floor.
   */
  widthMode?: PanelWidthMode;
  /**
   * @deprecated Pass `widthMode` instead — the boolean cannot express
   * `"match-trigger"`. `true` → `"fit-content"`, `false`/undefined →
   * `"at-least-trigger"`. An explicit `widthMode` always wins.
   */
  fitContent?: boolean;
  /**
   * Content padding for both sheet and web floating panel.
   * Use "none" for self-contained widgets (ColorPicker, DatePicker, TimePicker)
   * that handle their own internal spacing.
   */
  contentPadding?: 'none' | 'default';
  /**
   * The content sits one density step below the page, as the
   * calendar does. The web panel's radius caps at that step's padding
   * (CONTAINER-CAP), since a `contentPadding="none"` widget pads itself there.
   */
  compact?: boolean;
  /**
   * Tamagui transition token for sheet/overlay animations.
   */
  transition?: string;
  /**
   * Fixed header rendered above the scrollable content (e.g. search bar in Combobox).
   * Only applies in sheet mode.
   */
  header?: ReactNode;
  /**
   * Native sheet mode: open the sheet at its full height (85% of the window)
   * with the scroll area filling it, instead of content-driven height.
   * For search-driven panels whose result list streams in as the user types
   * (Awesomebar, Link fields) a content-fit sheet opens as a sliver showing
   * only the search input. Web small-viewport sheets get the tall treatment
   * from `scrollable` (percent snap points) instead.
   */
  sheetFill?: boolean;
  /**
   * Props passed to Sheet.ScrollView when scrollable. Use for onScroll (e.g. infinite load).
   */
  scrollViewProps?: ScrollViewProps;
  /**
   * Native-only (iOS/Android): explicit VoiceOver/TalkBack name, value, and
   * hint for the sheet trigger Pressable. On native the trigger subtree is
   * pointerEvents="none", so its aria wiring never reaches the screen reader —
   * the strings must live on the Pressable itself. Web ignores this.
   */
  triggerA11y?: { label?: string; value?: string; hint?: string };
  /**
   * Stretch keeps the whole field pressable by default. Content lets an
   * adornment trigger hug its content inside a composite field.
   */
  triggerSizing?: 'stretch' | 'content';
  /**
   * How the trigger opens the panel. `"press"` (default) is click/tap.
   * `"contextmenu"` is the ContextMenu gesture: web `contextmenu` (right-click
   * / Shift+F10), native long-press. Primary click does not open. Same overlay
   * stack — not a second positioning engine. The floating panel opens AT the
   * gesture's point as a free overlay (`OVERLAY_ANCHOR_GAP` from it, flipping
   * at the viewport edges); a keyboard open has no point and opens from the
   * trigger's bottom start corner.
   */
  openOn?: 'press' | 'contextmenu';
}

const keyboardOriginated = (keyboardOpenRef: { current: boolean } | undefined) =>
  wasKeyboardFocus() || Boolean(keyboardOpenRef?.current);

const focusAlreadyInside = (frame: HTMLElement) => {
  const active = document.activeElement;
  return active instanceof HTMLElement && frame.contains(active) && active !== frame;
};

const firstFocusableIn = (frame: HTMLElement) => {
  const first = frame.querySelector<HTMLElement>(PANEL_FOCUSABLE);
  return first && first !== frame ? first : null;
};

/** Move focus to the first control only when the panel was opened by keyboard and focus is not already inside. */
const focusFirstControl = (frame: HTMLElement | null, keyboardOpenRef: { current: boolean } | undefined) => {
  if (!frame || !keyboardOriginated(keyboardOpenRef) || focusAlreadyInside(frame)) {
    return;
  }
  // SAFETY: focusVisible is a real FocusOptions member in browsers; the TS DOM lib predates it.
  firstFocusableIn(frame)?.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
};

const useKeyboardFocusIntoPanel = (
  open: boolean,
  frameRef: { current: HTMLElement | null },
  keyboardOpenRef?: { current: boolean },
) => {
  useEffect(() => {
    if (!open || !isWeb) {
      return noop;
    }
    const focusFirst = () => {
      focusFirstControl(frameRef.current, keyboardOpenRef);
    };
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(focusFirst);
    });
    const timeout = setTimeout(focusFirst, 0);
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
      clearTimeout(timeout);
    };
  }, [open, frameRef, keyboardOpenRef]);
};

// ── FloatingPanel ─────────────────────────────────────────────

// Canonical float↔sheet pivot (theme `layoutBreakpoints.medium` = Tamagui
// v5 `$sm` 640). Same pivot as DataTable's
// card↔grid switch, so one viewport never mixes idioms.
const overlayFloatBreakpoint = OVERLAY_BREAKPOINT;

/**
 * Viewport-based float↔sheet check that updates on resize (useMedia may not
 * re-render on resize). Name kept for API compatibility; "gtSm" reads as
 * "wide enough to float" (≥ OVERLAY_BREAKPOINT), not the dead v4 media key.
 */
const subscribeViewport = (listener: () => void) => {
  if (!isWeb || typeof window === 'undefined') {
    return noop;
  }
  // oxlint-disable-next-line github/prefer-observers -- viewport width drives the float/sheet switch, not an element size
  window.addEventListener('resize', listener);
  return () => {
    window.removeEventListener('resize', listener);
  };
};

const viewportSnapshot = () => isWeb && typeof window !== 'undefined' && window.innerWidth > overlayFloatBreakpoint;

const serverViewportSnapshot = () => false;

export const useViewportGtSm = () => useSyncExternalStore(subscribeViewport, viewportSnapshot, serverViewportSnapshot);

// ── Sheet (mobile / native / forced) ──────────────────────────

/**
 * A closed tamagui Sheet keeps its children mounted and parks the frame
 * below the viewport, so state inside survives a reopen. Parked, the frame
 * must leave the accessibility tree and the Tab order.
 */
const useParkedFrameInert = (open: boolean, frameRef: RefObject<HTMLElement | null>) => {
  useEffect(() => {
    if (!isWeb) {
      return;
    }
    const frame = frameRef.current;
    if (!frame || !('setAttribute' in frame)) {
      return;
    }
    if (open) {
      frame.removeAttribute('inert');
      frame.removeAttribute('aria-hidden');
    } else {
      frame.setAttribute('inert', '');
      frame.setAttribute('aria-hidden', 'true');
    }
  }, [open, frameRef]);
};

/** Open/close with the disabled guard, and every open starting at the top snap point. */
const useSheetState = (onOpenChange: (open: boolean) => void, disabled = false) => {
  const [position, setPosition] = useState(0);
  const handleOpenChange = (next: boolean) => {
    if (disabled) {
      return;
    }
    // Every open starts at the top snap point — not wherever the previous
    // drag left the sheet (a stale low snap reintroduces the sliver-open).
    if (next) {
      setPosition(0);
    }
    onOpenChange(next);
  };
  return { position, setPosition, handleOpenChange };
};

// `trigger` is a SLOT: this wrapper is what opens the sheet, so the press has
// to travel from the slot's content out to here. Tamagui's press wrapper
// calls `e.stopPropagation()` on any component carrying its own
// `onPress`/`onClick` (`@tamagui/web` `createComponent`, the `onPress`
// branch), so a PRESSABLE trigger — a Button — swallowed the click and the
// sheet never opened, by pointer OR by keyboard. Capture runs before any
// descendant handler, and also catches the click Button synthesizes for
// Enter/Space. Web-only: capture is a DOM concept, and the native
// half owns the gesture outright (index.native.tsx puts the trigger subtree
// behind `pointerEvents="none"` so nothing in it can claim the responder).
//
// Both openers below are `true`, never `!open`. React installs its capture
// and bubble root listeners separately, so a discrete click flushes the
// capture update BEFORE the bubble handler reads `open`, and a toggle there
// shut the sheet it had just opened. Nothing is lost: the sheet is modal, so
// its overlay covers the trigger and the toggle could only ever have run
// with `open === false`.
const sheetTriggerProps = (openFromTrigger: (event?: PanelActionEvent) => void, isContextMenu: boolean) => {
  if (isContextMenu) {
    return isWeb
      ? {
          onContextMenu: (event: { preventDefault: () => void }) => {
            event.preventDefault();
            openFromTrigger();
          },
        }
      : {};
  }
  return { onPress: openFromTrigger, ...(isWeb ? { onClickCapture: openFromTrigger } : undefined) };
};

const SheetScroll = ({
  hasHeader,
  scrollViewProps,
  children,
}: Pick<FloatingPanelProps, 'scrollViewProps' | 'children'> & { hasHeader: boolean }) => {
  // SAFETY: Sheet.ScrollView is a Tamagui wrapper over the same RN ScrollView, so RN ScrollViewProps are valid on it.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Tamagui's prop type is a superset the RN type does not reach
  const sheetScrollProps = scrollViewProps as ComponentProps<typeof Sheet.ScrollView> | undefined;
  return (
    <Sheet.ScrollView
      flex={hasHeader ? 1 : undefined}
      {...sheetScrollProps}>
      {children}
    </Sheet.ScrollView>
  );
};

/** Inert while parked, modal focus scope while open, and the focus-into-frame on keyboard open. */
const useSheetFrame = (open: boolean, skipReturnFocusRef: FloatingPanelProps['skipReturnFocusRef']) => {
  // Sheet has no focus scope — move focus into the
  // frame on open, trap Tab while open, return focus to the trigger on close.
  const sheetFrameRef = useRef<HTMLElement | null>(null);
  useParkedFrameInert(open, sheetFrameRef);
  useSheetModalFocus(open, sheetFrameRef, skipReturnFocusRef);
  useKeyboardFocusIntoPanel(open, sheetFrameRef);
  return sheetFrameRef;
};

type SheetTriggerProps = Pick<FloatingPanelProps, 'trigger' | 'triggerEnd' | 'disabled'> & {
  contentSized: boolean;
  isContextMenu: boolean;
  onOpen: () => void;
};

const SheetTrigger = ({ trigger, triggerEnd, disabled, contentSized, isContextMenu, onOpen }: SheetTriggerProps) => {
  const openFromTrigger = (event?: PanelActionEvent) => {
    if (event && isNestedPanelAction(event)) {
      return;
    }
    onOpen();
  };
  return (
    <View
      flexDirection="row"
      alignItems="center"
      width={contentSized ? 'auto' : '100%'}>
      <View
        flex={contentSized ? undefined : 1}
        minWidth={0}
        cursor={disabled ? 'not-allowed' : 'pointer'}
        opacity={disabled ? 0.5 : 1}
        {...sheetTriggerProps(openFromTrigger, isContextMenu)}>
        {trigger}
      </View>
      {triggerEnd}
    </View>
  );
};

interface SheetPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  position: number;
  onPositionChange: (position: number) => void;
  frameRef: RefObject<HTMLElement | null>;
  transition: ComponentProps<typeof Sheet>['transition'];
  scrollable: boolean | undefined;
  contentPadding: FloatingPanelProps['contentPadding'];
  header: ReactNode;
  scrollViewProps: FloatingPanelProps['scrollViewProps'];
  children: ReactNode;
}

/** The modal Tamagui Sheet: overlay, handle and the padded frame holding header and content. */
const SheetPanel = ({
  open,
  onOpenChange,
  position,
  onPositionChange,
  frameRef,
  transition,
  scrollable,
  contentPadding,
  header,
  scrollViewProps,
  children,
}: SheetPanelProps) => {
  const { knobProps } = useResolvedKnobs();
  const unpadded = contentPadding === 'none';
  const sheetFrameDomProps = {
    // Web file: the frame host is a DOM node.
    ref: (node: TamaguiElement | null) => {
      frameRef.current = node instanceof HTMLElement ? node : null;
    },
    tabIndex: -1,
  };
  return (
    <Sheet
      modal
      open={open}
      onOpenChange={onOpenChange}
      snapPoints={scrollable ? [92, 50, 25] : undefined}
      snapPointsMode={scrollable ? 'percent' : 'fit'}
      dismissOnSnapToBottom
      position={position}
      onPositionChange={onPositionChange}
      zIndex={zIndex.sheet}
      transition={transition}>
      <Sheet.Overlay
        transition={transition}
        backgroundColor="shadow6"
        opacity="enter:0 exit:0"
      />
      <Sheet.Handle />
      <Sheet.Container
        // tabIndex -1 makes the frame a programmatic focus target
        // without joining the tab order.
        {...sheetFrameDomProps}
        {...knobProps.elevatedSurface}
        {...panelChromeFocus}
        padding={unpadded ? '0' : knobProps.panelPadding.padding}
        gap={unpadded ? undefined : knobProps.gapLg.gap}>
        <Sheet.Background
          borderBottomLeftRadius={0}
          borderBottomRightRadius={0}
        />
        {header}
        {scrollable ? (
          <SheetScroll
            hasHeader={Boolean(header)}
            scrollViewProps={scrollViewProps}>
            {children}
          </SheetScroll>
        ) : (
          children
        )}
      </Sheet.Container>
    </Sheet>
  );
};

const FloatingPanelSheet = ({
  open,
  onOpenChange,
  skipReturnFocusRef,
  trigger,
  triggerEnd,
  triggerSizing = 'stretch',
  children,
  scrollable,
  disabled,
  contentPadding,
  transition: transitionProp,
  header,
  scrollViewProps,
  openOn = 'press',
}: FloatingPanelProps) => {
  const { knobProps } = useResolvedKnobs();
  // Honor animation=none (undefined) — do not hardcode "medium".
  const transition = transitionProp ?? knobProps.transition;
  const { position, setPosition, handleOpenChange } = useSheetState(onOpenChange, disabled);
  // Tamagui Sheet has no key handling (unlike the web floating mode, which
  // dismisses on Escape) — wire the dismissal intent here too.
  useSheetEscapeDismiss(open, () => {
    handleOpenChange(false);
  });
  const sheetFrameRef = useSheetFrame(open, skipReturnFocusRef);

  return (
    <>
      <SheetTrigger
        trigger={trigger}
        triggerEnd={triggerEnd}
        disabled={disabled}
        contentSized={triggerSizing === 'content'}
        isContextMenu={openOn === 'contextmenu'}
        onOpen={() => {
          handleOpenChange(true);
        }}
      />
      <SheetPanel
        open={open}
        onOpenChange={handleOpenChange}
        position={position}
        onPositionChange={setPosition}
        frameRef={sheetFrameRef}
        transition={transition}
        scrollable={scrollable}
        contentPadding={contentPadding}
        header={header}
        scrollViewProps={scrollViewProps}>
        {children}
      </SheetPanel>
    </>
  );
};

// ── Web floating panel (desktop) ──────────────────────────────

interface ReferenceTriggerProps {
  referenceProps: ReturnType<ReturnType<typeof useInteractions>['getReferenceProps']>;
  disabled: boolean | undefined;
  children: ReactNode;
}

const ReferenceTrigger = ({ referenceProps, disabled, children }: ReferenceTriggerProps) => (
  <View
    {...referenceProps}
    cursor={disabled ? 'not-allowed' : 'pointer'}
    opacity={disabled ? 0.5 : 1}
    // The cover contract is stated as a relation between the panel's top
    // edge and THIS element's bottom edge — the box floating-ui anchors
    // to, which is the whole trigger, not whatever glyph inside it was
    // clicked. Marking it keeps the measurement unambiguous (a ColorPicker
    // read from its swatch measures the swatch's inset, not the gap).
    // Same idiom TreeSelect already uses for `data-fp-panel`.
    data-fp-reference="">
    {children}
  </View>
);

const wheelGrowRefFor = (isFill: boolean, growRefs: OverlayRefs['growRefs']) =>
  isFill ? undefined : growRefs.grownRef;

/** A context menu hugs its content unless the caller said otherwise. */
const widthModeFor = (widthMode: PanelWidthMode | undefined, hugsContent: boolean): PanelWidthMode | undefined =>
  widthMode ?? (hugsContent ? 'fit-content' : undefined);

interface WebPanelLayerProps {
  panel: ReturnType<typeof useFloatingPanel>;
  refs: OverlayRefs;
  getFloatingProps: ComponentProps<typeof PanelSurface>['getFloatingProps'];
  onScroll: ComponentProps<typeof PanelSurface>['onScroll'];
  contentPadding: FloatingPanelProps['contentPadding'];
  children: ReactNode;
}

/** The portalled, positioned panel; the positioning state is committed into refs by the layout pass and read back here. */
const WebPanelLayer = ({ panel, refs, getFloatingProps, onScroll, contentPadding, children }: WebPanelLayerProps) =>
  panel.mounted && (
    <PanelPortal anchor={panel.triggerRef.current}>
      <PanelSurface
        panel={panel}
        getFloatingProps={getFloatingProps}
        overlayStyle={refs.overlayStyleRef.current}
        pointPlacement={refs.pointPlacementRef.current}
        floatingStyle={panel.floatingStyleRef.current}
        onScroll={onScroll}
        contentRef={refs.contentRef}
        contentPadding={contentPadding ?? 'default'}>
        {children}
      </PanelSurface>
    </PanelPortal>
  );

type WebPanelModelProps = Pick<
  FloatingPanelProps,
  'open' | 'onOpenChange' | 'skipReturnFocusRef' | 'disabled' | 'sizing' | 'widthMode' | 'compact' | 'openOn'
> & { fitContent?: FloatingPanelProps['fitContent'] };

/** Everything the web panel wires up: positioning state, floating-ui, focus return, reposition and interactions. */
const useWebPanel = ({
  open,
  onOpenChange,
  skipReturnFocusRef,
  disabled,
  sizing = 'grow',
  widthMode,
  fitContent,
  compact,
  openOn = 'press',
}: WebPanelModelProps) => {
  const isFill = sizing === 'fill';
  const isContextMenu = openOn === 'contextmenu';
  const refs = useOverlayRefs(open);

  const panel = useFloatingPanel({
    open,
    onOpenChange,
    disabled,
    repositionRef: refs.repositionFnRef,
    wheelGrowRef: wheelGrowRefFor(isFill, refs.growRefs),
    widthMode: widthModeFor(widthMode, isContextMenu && fitContent === undefined),
    fitContent,
    compact,
    freeOverlay: isContextMenu,
    onBeforeOpen: refs.resetPosition,
  });

  // Floating-ui useDismiss has no focus manager — when
  // Escape (or outside click on empty space) closes the panel while focus is
  // inside it, focus falls to <body>. Return it to the pre-open element
  // (the trigger's focusable). Deliberate focus moves elsewhere are kept.
  useReturnFocusOnClose(open, skipReturnFocusRef);
  useKeyboardFocusIntoPanel(open && panel.mounted, panel.refs.floating, refs.keyboardOpenRef);

  const repositionOverlay = useRepositionOverlay({ panel, refs, isFill, isContextMenu, open });
  const handleScroll = usePanelScrollHandler(panel, refs, isFill);
  const { referenceProps, getFloatingProps } = usePanelInteractions({
    panel,
    refs,
    open,
    disabled,
    isContextMenu,
    onOpenChange,
    repositionOverlay,
  });
  return { panel, refs, referenceProps, getFloatingProps, handleScroll };
};

const FloatingPanelWeb = ({ trigger, children, contentPadding = 'default', ...modelProps }: FloatingPanelProps) => {
  const { panel, refs, referenceProps, getFloatingProps, handleScroll } = useWebPanel(modelProps);
  const { disabled } = modelProps;

  // The panel is positioned by the previous layout pass: the measured geometry, the width-mode styles written by
  // floating-ui's size() middleware and the trigger element are all ref state that must be read during render.
  return (
    <>
      <ReferenceTrigger
        referenceProps={referenceProps}
        disabled={disabled}>
        {trigger}
      </ReferenceTrigger>

      <WebPanelLayer
        panel={panel}
        refs={refs}
        getFloatingProps={getFloatingProps}
        onScroll={handleScroll}
        contentPadding={contentPadding}>
        {children}
      </WebPanelLayer>
    </>
  );
};

export const FloatingPanel = (props: FloatingPanelProps) => {
  // Install modality tracking during render so the Enter that opens
  // the panel is already classified as keyboard-origin when focus moves in.
  if (isWeb) {
    ensureKeyboardModalityTracking();
  }
  const viewportGtSm = useViewportGtSm();
  // SSR and the hydration render use the same sheet structure. The viewport
  // snapshot switches to floating after hydration when the browser is wide.
  const shouldUseSheet = props.sheet ?? (!isWeb || !viewportGtSm);

  if (shouldUseSheet) {
    return <FloatingPanelSheet {...props} />;
  }
  return <FloatingPanelWeb {...props} />;
};
