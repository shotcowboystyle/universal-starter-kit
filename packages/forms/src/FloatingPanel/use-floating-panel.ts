import type { Middleware, Placement } from '@floating-ui/react';
import { autoUpdate, offset, shift, size, useFloating } from '@floating-ui/react';
import { OVERLAY_ATTACH_GAP, radiusStopFromToken, resolveRadiusClass, useResolvedKnobs } from '@repo/theme';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { getTokenValue } from 'tamagui';

import { clampDropdownRadius, scrollArrowThreshold } from '../shared/floating-list';

import { canUseDom, noop, usePageScrollLock, usePanelViewportFollow } from './panel-listeners';

/**
 * Snap a floating-ui coordinate to the device pixel grid. A fractional
 * overlay origin (e.g. after shift() near a viewport edge) draws its border
 * on a half-lit pixel row that reads as a doubled/ghosted edge next to the
 * trigger's crisp border (OVERLAY_ANCHOR_GAP rule: overlay borders must
 * coincide with the surfaces they align to by construction).
 */
const roundToDevicePixel = (value: number): number => {
  const dpr = canUseDom ? window.devicePixelRatio || 1 : 1;
  return Math.round(value * dpr) / dpr;
};

export const panelAnimationDuration = 180;
export const panelGrowDuration = 200;
export const panelViewportPadding = 10;
/** Gap between trigger and panel. The cover ruling makes this
 * ZERO for the FloatingPanel family: the panel attaches to the trigger it
 * was opened from. Aliased to the house token so there is one source
 * (Axiom 5); `OVERLAY_ANCHOR_GAP` still governs FREE overlays. */
export { OVERLAY_ATTACH_GAP as panelAnchorOffset } from '@repo/theme';

/**
 * How a panel's width relates to the trigger it opened from.
 * Three declared modes, not a boolean:
 * - `"fit-content"` — content-sized; the trigger's width is ignored. For
 *   icon-button triggers, where matching a 32px button would be absurd.
 * - `"match-trigger"` — width EXACTLY the trigger's, both when the content
 *   is narrower and when it is wider. The content scrolls or wraps.
 * - `"at-least-trigger"` — `max(trigger, content)`. The default, and the
 *   floor for every panel opened from a field-shaped trigger: a panel
 *   narrower than the control you clicked is not reachable.
 */
export type PanelWidthMode = 'fit-content' | 'match-trigger' | 'at-least-trigger';
export const panelTransition = `opacity ${panelAnimationDuration}ms ease-out, transform ${panelAnimationDuration}ms ease-out, top ${panelGrowDuration}ms ease-out, max-height ${panelGrowDuration}ms ease-out, height ${panelGrowDuration}ms ease-out`;

// ── Options ───────────────────────────────────────────────────

export interface UseFloatingPanelOptions {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
  /** Called just before the panel opens (e.g. to reset consumer-owned refs). */
  onBeforeOpen?: () => void;
  /** Consumer's reposition function — called on page scroll / resize. */
  repositionRef?: RefObject<(() => void) | null>;
  /**
   * When provided, page-scroll is also blocked when the user scrolls
   * past the boundary of this element (useful when the scroll area is
   * a child of the floating element, e.g. Combobox list area).
   */
  scrollBoundaryRef?: RefObject<HTMLElement | null>;
  /** Override default middleware ([offset, size]). Pass [] to disable. */
  middleware?: Middleware[];
  /** Enable floating-ui autoUpdate (default true). */
  useAutoUpdate?: boolean;
  /**
   * Boolean ref set to true on inside-panel wheel events.
   * The scroll-lock handler (document-level capture) flips this and
   * calls repositionRef, so consumers don't need a separate wheel listener.
   */
  wheelGrowRef?: RefObject<boolean>;
  /**
   * How the panel's width relates to its trigger.
   * Default `"at-least-trigger"`.
   */
  widthMode?: PanelWidthMode;
  /**
   * @deprecated Pass `widthMode` instead. `fitContent` is the two-valued
   * spelling of the same idea and cannot express `"match-trigger"`.
   * `true` → `"fit-content"`, `false`/undefined → `"at-least-trigger"`.
   * An explicit `widthMode` always wins.
   */
  fitContent?: boolean;
  /**
   * The panel's content sits one density step below the page, as
   * the calendar does. Its padding, and so its CONTAINER-CAP radius, resolve
   * at the compact space step.
   */
  compact?: boolean;
  /**
   * The panel opens at a point, not from the trigger's box (ContextMenu). It
   * shares no corner with the trigger, so its radius stays the CONTAINER-CAP
   * value instead of dropping to the trigger's drawn arc.
   */
  freeOverlay?: boolean;
}

/** One place that resolves the deprecated boolean onto the three modes, so
 *  the hook and the component cannot disagree about what a consumer meant. */
export const resolvePanelWidthMode = (widthMode: PanelWidthMode | undefined, fitContent = false): PanelWidthMode =>
  widthMode ?? (fitContent ? 'fit-content' : 'at-least-trigger');

// ── Return type ───────────────────────────────────────────────

export interface UseFloatingPanelReturn {
  context: ReturnType<typeof useFloating>['context'];
  refs: ReturnType<typeof useFloating>['refs'];
  x: number;
  y: number;
  strategy: ReturnType<typeof useFloating>['strategy'];
  update: () => void;

  mounted: boolean;
  visible: boolean;
  placement: Placement;
  arrowUp: boolean;
  arrowDown: boolean;

  triggerRef: RefObject<HTMLElement | null>;
  arrowScrollDirRef: RefObject<'up' | 'down' | null>;
  floatingStyleRef: RefObject<Record<string, number>>;
  initializingRef: RefObject<boolean>;

  computePlacement: () => void;
  updateArrows: (element: HTMLElement) => void;
  setReferenceRef: (node: HTMLElement | null) => void;
  setMounted: Dispatch<SetStateAction<boolean>>;

  /**
   * Panel corner radius: CONTAINER-CAP on the panel's own padding,
   * lowered to the trigger's measured drawn radius once open when that arc
   * is smaller, so the panel never rounds past the control it hangs from.
   */
  dropdownRadius: string | number;
  hasBorder: boolean;
  knobProps: ReturnType<typeof useResolvedKnobs>['knobProps'];
}

// ── Hook ──────────────────────────────────────────────────────

/** A box paints a corner if it draws a radius, a border or a background. */
/** Computed lengths carry a unit ("12px"), which `Number()` would turn into NaN. */
// oxlint-disable-next-line unicorn/prefer-number-coercion -- parseFloat is required to drop the "px" suffix
export const parsePx = (value: string): number => Number.parseFloat(value);

const paintsACorner = (el: HTMLElement): boolean => {
  const cs = getComputedStyle(el);
  if (parsePx(cs.borderTopLeftRadius) > 0) {
    return true;
  }
  if (parsePx(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') {
    return true;
  }
  const bg = cs.backgroundColor;
  return bg !== '' && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)';
};

/**
 * The element the panel ANCHORS to is not always the element that PAINTS.
 * `FloatingPanelWeb` hands `setReferenceRef` to a layout-only
 * `<View>` wrapping the caller's `trigger` slot — it carries cursor and
 * opacity and draws nothing — so reading its computed radius returns 0px and
 * `min(0, h/2, w/2)` pins the panel to a square corner at EVERY stop, not
 * just at `full`. Select and Combobox escape it only because they spread the
 * reference onto `InputParts.Box`, which is the painted control itself.
 *
 * Positioning still measures the wrapper (that is the cover contract's box —
 * a ColorPicker read from its swatch would measure the swatch's inset).
 * Only the ARC descends: to the outermost box that shares the anchor's own
 * top-left corner and actually paints one. Nothing painted → null, so the
 * caller falls back to the clamped token rather than to zero.
 */
const paintedCornerBox = (root: HTMLElement): HTMLElement | null => {
  if (paintsACorner(root)) {
    return root;
  }
  const rootRect = root.getBoundingClientRect();
  for (const el of root.querySelectorAll<HTMLElement>('*')) {
    const rect = el.getBoundingClientRect();
    const sharesCorner =
      rect.width > 0 &&
      rect.height > 0 &&
      Math.abs(rect.left - rootRect.left) <= 1 &&
      Math.abs(rect.top - rootRect.top) <= 1;
    if (sharesCorner && paintsACorner(el)) {
      return el;
    }
  }
  return null;
};

/**
 * OVERLAY_ANCHOR_GAP rule — radius equality: a panel that aligns to (or
 * covers) its trigger must draw the SAME corner arc as the trigger at the
 * shared corner region. Token equality is not enough — CSS shrinks
 * over-large radii to fit the box, so a `full` ($12 → 50px) trigger draws
 * ~22px arcs on a 44px-high field while a token-styled panel would draw its
 * own, different arc. Measure the trigger's effective (drawn) radius
 * instead and hand that px value to the panel.
 *
 * Exported for `use-floating-panel.test.tsx`: the arc is measured, not
 * declared, so the only way to lock it is to feed it real boxes.
 */
export const measureDrawnRadius = (el: HTMLElement): number | null => {
  const box = paintedCornerBox(el);
  if (!box) {
    return null;
  }
  const raw = parsePx(getComputedStyle(box).borderTopLeftRadius);
  if (!Number.isFinite(raw)) {
    return null;
  }
  const rect = box.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  return Math.min(raw, rect.height / 2, rect.width / 2);
};

type KnobProps = ReturnType<typeof useResolvedKnobs>['knobProps'];

/** Floating panels are filed under CONTAINER-CAP: the class value is the ceiling on the panel radius. */
const containerCapRadius = (knobProps: KnobProps): number | undefined => {
  const radiusStop = radiusStopFromToken(knobProps.borderRadius.borderRadius);
  // SAFETY: panelPadding.padding is a space token or 'auto'/'unset'; getTokenValue returns the raw value for non-tokens.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- knob padding is typed wider than getTokenValue's token union
  const paddingToken = knobProps.panelPadding.padding as Parameters<typeof getTokenValue>[0];
  const panelPadPx: unknown = getTokenValue(paddingToken, 'space');
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- getTokenValue resolves to a number or a raw string; only numbers are px
  if (!radiusStop || typeof panelPadPx !== 'number') {
    return undefined;
  }
  return resolveRadiusClass('CONTAINER-CAP', radiusStop, { paddingPx: panelPadPx });
};

/** Below the cap the panel keeps the trigger's drawn arc (see measureDrawnRadius) once measured on open. */
const resolveDropdownRadius = (knobProps: KnobProps, measuredRadius: number | null): string | number => {
  const radiusCap = containerCapRadius(knobProps);
  if (radiusCap === undefined) {
    return measuredRadius ?? clampDropdownRadius(knobProps.borderRadius.borderRadius);
  }
  return Math.min(measuredRadius ?? radiusCap, radiusCap);
};

/**
 * Width modes. `at-least-trigger` writes only min-width, so content may still
 * grow the panel wider; `match-trigger` pins all three so the panel is the
 * trigger's width EXACTLY, for content narrower AND wider than it.
 *
 * Any oversize on an anchored listbox breaks the flush start-alignment (a
 * wider panel near the viewport edge gets shift()ed off the trigger's x) and
 * lets trigger decorations peek around the panel as ghosted edges.
 */
const applyTriggerWidth = (
  widthMode: PanelWidthMode,
  width: number,
  floating: HTMLElement,
  floatingStyleRef: RefObject<Record<string, number>>,
) => {
  const exact = widthMode === 'match-trigger';
  Object.assign(floatingStyleRef.current, exact ? { minWidth: width, width, maxWidth: width } : { minWidth: width });
  floating.style.minWidth = `${width}px`;
  if (exact) {
    floating.style.width = `${width}px`;
    floating.style.maxWidth = `${width}px`;
  }
};

const buildDefaultMiddleware = (
  widthMode: PanelWidthMode,
  floatingStyleRef: RefObject<Record<string, number>>,
): Middleware[] => [
  // Cover ruling: the family ATTACHES to its trigger. Zero.
  offset({ mainAxis: OVERLAY_ATTACH_GAP }),
  // Horizontal collision handling: panels anchored near the right viewport
  // edge (e.g. a ColorPicker in the last table column) shift back into view
  // instead of clipping. Vertical placement is handled by computePlacement.
  shift({ padding: panelViewportPadding }),
  ...(widthMode === 'fit-content'
    ? []
    : [
        size({
          apply({
            rects: {
              reference: { width },
            },
            elements,
          }) {
            applyTriggerWidth(widthMode, width, elements.floating, floatingStyleRef);
          },
          padding: panelViewportPadding,
        }),
      ]),
];

const scrollToTop = (element: HTMLElement | null) => {
  if (element) {
    element.scrollTop = 0;
  }
};

interface OpenLifecycleInput {
  open: boolean;
  setupForOpen: () => void;
  needsSetupRef: RefObject<boolean>;
  closingTimerRef: RefObject<ReturnType<typeof setTimeout> | null>;
  setMounted: Dispatch<SetStateAction<boolean>>;
  setVisible: Dispatch<SetStateAction<boolean>>;
  setArrowUp: Dispatch<SetStateAction<boolean>>;
  setArrowDown: Dispatch<SetStateAction<boolean>>;
}

/** Opening mounts then reveals over two frames; closing hides at once and unmounts after the exit animation. */
const useOpenLifecycle = ({
  open,
  setupForOpen,
  needsSetupRef,
  closingTimerRef,
  setMounted,
  setVisible,
  setArrowUp,
  setArrowDown,
}: OpenLifecycleInput) => {
  // oxlint-disable-next-line react-doctor/effect-needs-cleanup -- the pending close timer lives in closingTimerRef: reopening clears it and usePanelRefs clears it on unmount
  useEffect(() => {
    if (open) {
      if (needsSetupRef.current) {
        setupForOpen();
      }
      needsSetupRef.current = true;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setVisible(true);
        });
      });
      return;
    }
    setVisible(false);
    setArrowUp(false);
    setArrowDown(false);
    if (closingTimerRef.current !== null) {
      clearTimeout(closingTimerRef.current);
    }
    closingTimerRef.current = setTimeout(() => {
      setMounted(false);
    }, panelAnimationDuration);
  }, [open, setupForOpen, needsSetupRef, closingTimerRef, setMounted, setVisible, setArrowUp, setArrowDown]);
};

const usePanelPlacement = (triggerRef: RefObject<HTMLElement | null>) => {
  const [placement, setPlacement] = useState<Placement>('bottom-start');
  const computePlacement = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') {
      return;
    }
    const rect = el.getBoundingClientRect();
    setPlacement(rect.top > window.innerHeight - rect.bottom ? 'top-start' : 'bottom-start');
  }, [triggerRef]);
  return { placement, computePlacement };
};

const useArrowState = () => {
  const [arrowUp, setArrowUp] = useState(false);
  const [arrowDown, setArrowDown] = useState(false);
  const updateArrows = useCallback((element: HTMLElement) => {
    const up = element.scrollTop > scrollArrowThreshold;
    const down = element.scrollTop < element.scrollHeight - element.clientHeight - scrollArrowThreshold;
    setArrowUp((prev) => (prev === up ? prev : up));
    setArrowDown((prev) => (prev === down ? prev : down));
  }, []);
  return { arrowUp, arrowDown, setArrowUp, setArrowDown, updateArrows };
};

const useResizeSync = (update: () => void, open: boolean) => {
  // oxlint-disable-next-line react-doctor/advanced-event-handler-refs -- `update` is floating-ui's stable callback; the listener must follow it
  useLayoutEffect(() => {
    if (!canUseDom) {
      return noop;
    }
    // oxlint-disable-next-line github/prefer-observers -- viewport resize, not an element resize
    window.addEventListener('resize', update);
    if (open) {
      update();
    }
    return () => {
      window.removeEventListener('resize', update);
    };
  }, [update, open]);
};

const clearClosingTimer = (timerRef: RefObject<ReturnType<typeof setTimeout> | null>) => {
  if (timerRef.current !== null) {
    clearTimeout(timerRef.current);
  }
};

/** Refs the callbacks below read, so they stay stable and never close over a stale prop. */
const usePanelRefs = (onBeforeOpen: (() => void) | undefined, onOpenChange: (open: boolean) => void) => {
  const onBeforeOpenRef = useRef(onBeforeOpen);
  const onOpenChangeRef = useRef(onOpenChange);
  useLayoutEffect(() => {
    onBeforeOpenRef.current = onBeforeOpen;
    onOpenChangeRef.current = onOpenChange;
  });
  const closingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      clearClosingTimer(closingTimerRef);
    },
    [],
  );
  return {
    onBeforeOpenRef,
    onOpenChangeRef,
    closingTimerRef,
    triggerRef: useRef<HTMLElement | null>(null),
    arrowScrollDirRef: useRef<'up' | 'down' | null>(null),
    floatingStyleRef: useRef<Record<string, number>>({}),
    initializingRef: useRef(false),
    needsSetupRef: useRef(true),
  };
};

type PanelRefs = ReturnType<typeof usePanelRefs>;

interface SetupInput {
  refs: PanelRefs;
  computePlacement: () => void;
  freeOverlay: boolean;
  setMeasuredRadius: Dispatch<SetStateAction<number | null>>;
  setMounted: Dispatch<SetStateAction<boolean>>;
}

/** Everything that must happen at the moment the panel opens: placement, radius measure, reset, mount. */
const useSetupForOpen = ({ refs, computePlacement, freeOverlay, setMeasuredRadius, setMounted }: SetupInput) => {
  const { triggerRef, onBeforeOpenRef, closingTimerRef, floatingStyleRef, initializingRef } = refs;
  return useCallback(() => {
    computePlacement();
    if (canUseDom && triggerRef.current !== null) {
      setMeasuredRadius(freeOverlay ? null : measureDrawnRadius(triggerRef.current));
    }
    onBeforeOpenRef.current?.();
    clearClosingTimer(closingTimerRef);
    floatingStyleRef.current = {};
    initializingRef.current = true;
    setMounted(true);
  }, [
    computePlacement,
    freeOverlay,
    setMeasuredRadius,
    setMounted,
    triggerRef,
    onBeforeOpenRef,
    closingTimerRef,
    floatingStyleRef,
    initializingRef,
  ]);
};

interface OpenRequest {
  disabled: boolean | undefined;
  refs: PanelRefs;
  setupForOpen: () => void;
  floatingElement: HTMLElement | null;
}

/** floating-ui asked to open or close: a disabled panel refuses to open; an open request sets up and resets scroll first. */
const requestOpenChange = (nextOpen: boolean, { disabled, refs, setupForOpen, floatingElement }: OpenRequest) => {
  if (disabled && nextOpen) {
    return;
  }
  if (nextOpen) {
    refs.needsSetupRef.current = false;
    setupForOpen();
    scrollToTop(floatingElement);
  }
  refs.onOpenChangeRef.current(nextOpen);
};

interface PanelFloatingInput {
  open: boolean;
  disabled: boolean | undefined;
  placement: Placement;
  widthMode: PanelWidthMode;
  middleware: Middleware[] | undefined;
  useAutoUpdate: boolean | undefined;
  refs: PanelRefs;
  setupForOpen: () => void;
}

/** The floating-ui instance, with the open request routed through the panel's own setup, and the trigger ref setter. */
const usePanelFloating = ({
  open,
  disabled,
  placement,
  widthMode,
  middleware,
  useAutoUpdate = true,
  refs,
  setupForOpen,
}: PanelFloatingInput) => {
  const {
    x,
    y,
    strategy,
    context,
    refs: floatingRefs,
    update,
  } = useFloating({
    open,
    onOpenChange: (nextOpen) => {
      requestOpenChange(nextOpen, {
        disabled,
        refs,
        setupForOpen,
        floatingElement: floatingRefs.floating.current,
      });
    },
    strategy: 'fixed',
    placement,
    whileElementsMounted: useAutoUpdate ? autoUpdate : undefined,
    middleware: middleware ?? buildDefaultMiddleware(widthMode, refs.floatingStyleRef),
  });

  const { triggerRef } = refs;
  const setReferenceRef = useCallback(
    (node: HTMLElement | null) => {
      triggerRef.current = node;
      floatingRefs.setReference(node);
    },
    [floatingRefs, triggerRef],
  );

  return { x, y, strategy, context, floatingRefs, update, setReferenceRef };
};

export const useFloatingPanel = (options: UseFloatingPanelOptions): UseFloatingPanelReturn => {
  const {
    open,
    onOpenChange,
    disabled,
    onBeforeOpen,
    repositionRef,
    scrollBoundaryRef,
    middleware: middlewareProp,
    useAutoUpdate,
    wheelGrowRef,
    widthMode: widthModeProp,
    // oxlint-disable-next-line typescript/no-deprecated -- the hook still honors the deprecated boolean for existing callers
    fitContent,
    compact,
    freeOverlay = false,
  } = options;
  const widthMode = resolvePanelWidthMode(widthModeProp, fitContent);
  const { knobProps } = useResolvedKnobs({ compact });
  const hasBorder = knobProps.borderRadius.borderWidth > 0;
  const [measuredRadius, setMeasuredRadius] = useState<number | null>(null);
  const dropdownRadius = resolveDropdownRadius(knobProps, measuredRadius);

  // ── State ─────────────────────────────────────────────────

  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const { arrowUp, arrowDown, setArrowUp, setArrowDown, updateArrows } = useArrowState();

  const refs = usePanelRefs(onBeforeOpen, onOpenChange);
  const { triggerRef, arrowScrollDirRef, floatingStyleRef, initializingRef, needsSetupRef } = refs;
  const { placement, computePlacement } = usePanelPlacement(triggerRef);
  const setupForOpen = useSetupForOpen({ refs, computePlacement, freeOverlay, setMeasuredRadius, setMounted });

  useOpenLifecycle({
    open,
    setupForOpen,
    needsSetupRef,
    closingTimerRef: refs.closingTimerRef,
    setMounted,
    setVisible,
    setArrowUp,
    setArrowDown,
  });

  const { x, y, strategy, context, floatingRefs, update, setReferenceRef } = usePanelFloating({
    open,
    disabled,
    placement,
    widthMode,
    middleware: middlewareProp,
    useAutoUpdate,
    refs,
    setupForOpen,
  });

  // ── Page scroll lock ──────────────────────────────────────

  usePageScrollLock({
    active: open && mounted,
    floatingRef: floatingRefs.floating,
    scrollBoundaryRef,
    wheelGrowRef,
    repositionRef,
  });

  // ── Close on offscreen + reposition on scroll / resize ────

  usePanelViewportFollow({ open, triggerRef, onOpenChangeRef: refs.onOpenChangeRef, repositionRef });

  useResizeSync(update, open);

  return {
    context,
    refs: floatingRefs,
    x: roundToDevicePixel(x),
    y: roundToDevicePixel(y),
    strategy,
    update,
    mounted,
    visible,
    placement,
    arrowUp,
    arrowDown,
    triggerRef,
    arrowScrollDirRef,
    floatingStyleRef,
    initializingRef,
    computePlacement,
    updateArrows,
    setReferenceRef,
    setMounted,
    dropdownRadius,
    hasBorder,
    knobProps,
  };
};
