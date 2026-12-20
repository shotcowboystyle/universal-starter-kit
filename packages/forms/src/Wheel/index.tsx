import { useResolvedKnobs } from '@repo/theme';
import type { KnobProps } from '@repo/theme';
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  WheelEvent as ReactWheelEvent,
  ReactNode,
  RefObject,
} from 'react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PanResponder } from 'react-native';
import type { GestureResponderEvent, GestureResponderHandlers } from 'react-native';
import type { GetProps, SizeTokens } from 'tamagui';
import { View, getTokens, getVariableValue, isWeb, styled, Text } from 'tamagui';

import { t } from '../shared/t';

import { fireSelectionHaptic } from './haptic';
import { WheelEdgeFade } from './WheelEdgeFade';

// ── Types ─────────────────────────────────────────────────────

export interface WheelItem<T = string | number> {
  value: T;
  label?: string;
}

/** iOS 14 multi-column highlight joining (CupertinoPicker capStart/capEnd). */
export type WheelHighlightEdges = 'all' | 'start' | 'end' | 'none';

export interface WheelProps<T = string | number> {
  /** Array of items to display */
  items: (T | WheelItem<T>)[];
  /** Currently selected value */
  value?: T;
  /** Called when selection changes */
  onChange?: (value: T) => void;
  /** Number of visible items (should be odd for center alignment) */
  visibleItems?: 3 | 5 | 7;
  /** Height of each item */
  itemHeight?: number;
  /** Column width in px. Items are absolutely positioned, so this is the painted width. */
  width?: number;
  /** Custom render function for items */
  renderItem?: (item: T, index: number, isSelected: boolean) => ReactNode;
  /** Whether the wheel is disabled */
  disabled?: boolean;
  /** Size token for text */
  size?: SizeTokens;
  /**
   * When true (and there are at least 2 items), scrolling wraps at the ends
   * instead of rubber-banding. Uses virtual rows with modulo item indexing.
   */
  loop?: boolean;
  /**
   * How the iOS selection fill rounds and insets. `"all"` is a standalone
   * column; `"start"` / `"end"` / `"none"` join adjacent columns into one band.
   */
  highlightEdges?: WheelHighlightEdges;
  /** Stretch inside a row of columns (time picker). */
  flex?: number;
  /**
   * Fires once each time a different item crosses the center band (drag,
   * flick, or snap). Native wires this to a selection haptic.
   */
  onItemCross?: (value: T, index: number) => void;
  /** Accessible name for the picker (web renders role="slider"). */
  'aria-label'?: string;
}

// ── iOS Physics Constants ─────────────────────────────────────
// Based on Apple's UIScrollView deceleration behavior

/** Apple's PKScrollViewDecelerationFrictionFactor */
const friction = 0.95;
/** Minimum velocity before snapping */
const minVelocity = 0.5;
/** Velocity multiplier for momentum feel */
const momentumMultiplier = 0.8;
/** Apple's rubber-banding constant */
const rubberBandConstant = 0.55;
const tapSlopPx = 8;

interface WheelPointer {
  clientY: number;
  pointerId: number;
  locationY?: number;
}

/**
 * Flutter CupertinoPicker / UIPickerView cylinder. diameterRatio 1.07 and
 * squeeze 1.45 are the Cupertino defaults — a shallow drum, not a 70° fan.
 */
const diameterRatio = 1.07;
const squeeze = 1.45;
const perspectivePx = 400;
const defaultColumnWidth = 88;

/** Type scale for wheel numerals — iOS UIPickerView is ~21pt at default size. */
const wheelFontBySize = {
  small: '6',
  medium: '8',
  large: '9',
} as const satisfies Record<'small' | 'medium' | 'large', SizeTokens>;

/** Durations for discrete snaps (mirrors theme animationConfig). */
const transitionDurationsMs = {
  bouncy: 200,
  lazy: 600,
  slow: 500,
  medium: 250,
  quick: 100,
  tooltip: 400,
  snappy: 80,
  gentle: 450,
} as const satisfies Record<string, number>;

const defaultSnapDurationMs = 100;

/** Snap duration for a knob transition token; unknown tokens use the default, `undefined` (animation "none") means jump. */
const snapDurationFor = (transition: KnobProps['transition']): number =>
  transition == null
    ? 0
    : (Object.entries(transitionDurationsMs).find(([name]) => name === transition)?.[1] ?? defaultSnapDurationMs);

/** Wheel numeral size: the explicit prop, else the density knob's step, else the medium step. */
const fontSizeFor = (sizeProp: SizeTokens | undefined, sizeKnob: string): SizeTokens =>
  sizeProp ?? Object.entries(wheelFontBySize).find(([name]) => name === sizeKnob)?.[1] ?? wheelFontBySize.medium;

// The interactive wrapper is a raw <div>, so the non-removable focus-visible
// ring (2px solid $outlineColor) has to come from
// an injected stylesheet — inline styles cannot express :focus-visible.
// Inset (−2px): the viewport clips overflow to radius (clipping arm).
const WHEEL_FOCUS_STYLE_ID = 'mp1-wheel-focus';
const ensureWheelFocusStyles = () => {
  if (!isWeb || typeof document === 'undefined') {
    return;
  }
  if (document.querySelector(`#${WHEEL_FOCUS_STYLE_ID}`)) {
    return;
  }
  const style = document.createElement('style');
  style.id = WHEEL_FOCUS_STYLE_ID;
  style.textContent =
    '.mp1-wheel-wrapper:focus-visible { outline: 2px solid var(--outlineColor, var(--c-outlineColor, CanvasText)); outline-offset: -2px; }';
  document.head.append(style);
};

const wheelMaskStyle: CSSProperties | undefined = isWeb
  ? {
      WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.28) 0%, #000 32%, #000 68%, rgba(0,0,0,0.28) 100%)',
      maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.28) 0%, #000 32%, #000 68%, rgba(0,0,0,0.28) 100%)',
    }
  : undefined;

/** Static part of a web row's inline style; only height/transform/opacity vary per render. */
const webRowBaseStyle: CSSProperties = {
  position: 'absolute',
  left: 0,
  right: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  pointerEvents: 'none',
  transformOrigin: 'center center',
  transformStyle: 'preserve-3d',
  backfaceVisibility: 'hidden',
};

const wheelCursor = (disabled: boolean): 'not-allowed' | 'grab' => (disabled ? 'not-allowed' : 'grab');

// ── Styled components ─────────────────────────────────────────

const WheelContainer = styled(View, {
  name: 'Wheel',
  position: 'relative',
  overflow: 'hidden',
  userSelect: 'none',
});

const WheelItemContainer = styled(View, {
  name: 'WheelItem',
  position: 'absolute',
  left: 0,
  right: 0,
  alignItems: 'center',
  justifyContent: 'center',
  userSelect: 'none',
});

const SelectionIndicator = styled(View, {
  name: 'WheelSelectionIndicator',
  position: 'absolute',
  left: 0,
  right: 0,
  pointerEvents: 'none',
});

// ── Helper functions ──────────────────────────────────────────

const normalizeItem = <T,>(item: T | WheelItem<T>): WheelItem<T> => {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- items are either a bare value or a { value, label } descriptor with no discriminant; the shape is the only way to tell them apart
  if (typeof item === 'object' && item !== null && 'value' in item) {
    return item;
  }
  return { value: item, label: String(item) };
};

const getItemLabel = <T,>(item: T | WheelItem<T>): string => {
  const normalized = normalizeItem(item);
  return normalized.label ?? String(normalized.value);
};

const getItemValue = <T,>(item: T | WheelItem<T>): T => {
  const normalized = normalizeItem(item);
  return normalized.value;
};

/** Non-negative modulo (JavaScript % can be negative for negative lhs). */
const modIndex = (row: number, n: number): number => {
  if (n <= 0) {
    return 0;
  }
  return ((row % n) + n) % n;
};

/** Data index seated in the center band for a scroll offset (wrapped when looping, clamped otherwise). */
const liveIndexFor = (n: number, loopEnabled: boolean, scrollOffset: number, itemHeight: number): number => {
  if (n === 0) {
    return 0;
  }
  const row = Math.round(scrollOffset / itemHeight);
  return loopEnabled ? modIndex(row, n) : Math.max(0, Math.min(row, n - 1));
};

/**
 * Scroll offset that shows the same item as `targetOffset` (same row mod n), chosen so its
 * value is closest to `referenceOffset` — shortest motion when animating from `referenceOffset`.
 */
const equivalentOffsetNear = (referenceOffset: number, targetOffset: number, n: number, itemHeight: number): number => {
  if (n <= 0 || itemHeight <= 0) {
    return targetOffset;
  }
  const rT = Math.round(targetOffset / itemHeight);
  const m = modIndex(rT, n);
  const span = n * itemHeight;
  const base = m * itemHeight;
  const k = Math.round((referenceOffset - base) / span);
  return base + k * span;
};

/** Shortest steps on the item circle from current row to target data index. */
const nearestRowForDataIndex = (currentRow: number, targetDataIndex: number, n: number): number => {
  const currentMod = modIndex(currentRow, n);
  let delta = targetDataIndex - currentMod;
  if (delta > n / 2) {
    delta -= n;
  }
  if (delta < -n / 2) {
    delta += n;
  }
  return currentRow + delta;
};

// Rubber-band effect for over-scrolling (iOS style)
const rubberBand = (offset: number, dimension: number): number => {
  const c = rubberBandConstant;
  const x = Math.abs(offset);
  const result = (x * dimension * c) / (dimension + c * x);
  return offset < 0 ? -result : result;
};

/**
 * Project a row onto the Cupertino cylinder. Angle 0 sits in the selection
 * band; off-center rows recede with rotateX + foreshortening (not opacity —
 * row text stays on the AA $color11 ramp).
 */
const getItemTransform = (index: number, scrollOffset: number, itemHeight: number, containerHeight: number) => {
  const radius = (containerHeight * diameterRatio) / 2;
  const angle = (index * itemHeight - scrollOffset) / squeeze / Math.max(radius, 1);
  const clamped = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, angle));
  const centerTop = (containerHeight - itemHeight) / 2;
  const translateY = centerTop + radius * Math.sin(clamped);
  const rotateX = -(clamped * 180) / Math.PI;
  const scale = Math.max(0.72, Math.min(1, Math.cos(clamped)));
  return {
    translateY,
    rotateX,
    scale,
    opacity: 1,
  };
};

const tokenPx = (token: string, scale: 'radius' | 'space'): number => {
  const key = token.replace(/^\$/u, '');
  const entry = Object.entries(getTokens()[scale]).find(([name]) => name === key)?.[1];
  const px = entry === undefined ? Number.NaN : Number(getVariableValue(entry));
  if (Number.isFinite(px)) {
    return px;
  }
  return scale === 'radius' ? 9 : 8;
};

const highlightBandStyle = (edges: WheelHighlightEdges, radiusToken: string, pointy: boolean): CSSProperties => {
  const r = pointy ? 0 : tokenPx(radiusToken, 'radius');
  const inset = tokenPx('2', 'space');
  const capStart = edges === 'all' || edges === 'start';
  const capEnd = edges === 'all' || edges === 'end';
  return {
    borderStartStartRadius: capStart ? r : 0,
    borderStartEndRadius: capEnd ? r : 0,
    borderEndStartRadius: capStart ? r : 0,
    borderEndEndRadius: capEnd ? r : 0,
    marginInlineStart: capStart ? inset : 0,
    marginInlineEnd: capEnd ? inset : 0,
  };
};

const itemColor = (disabled: boolean, isSelected: boolean): 'color10' | 'color11' | 'color12' => {
  if (disabled) {
    return 'color10';
  }
  return isSelected ? 'color12' : 'color11';
};

/** Nothing to tear down when an effect has no listener to remove. */
const noopCleanup = () => {
  // Intentionally empty: the effect registered nothing.
};

// ── Motion: scroll state, snapping, momentum, controlled sync ──

interface WheelGeometry {
  n: number;
  itemHeight: number;
  visibleItems: number;
  loopEnabled: boolean;
  containerHeight: number;
  paddingItems: number;
  minOffset: number;
  maxOffset: number;
  snapDurationMs: number;
}

interface WheelMotionInput<T> {
  items: (T | WheelItem<T>)[];
  value: T | undefined;
  onChange: ((value: T) => void) | undefined;
  onItemCross: ((value: T, index: number) => void) | undefined;
  geometry: WheelGeometry;
}

interface FrameRefs {
  animationRef: RefObject<number | null>;
  isAnimatingRef: RefObject<boolean>;
}

/** Start a frame loop, replacing any one already running. */
const startFrames = ({ animationRef, isAnimatingRef }: FrameRefs, animate: (time: number) => void) => {
  isAnimatingRef.current = true;
  if (animationRef.current !== null) {
    cancelAnimationFrame(animationRef.current);
  }
  animationRef.current = requestAnimationFrame(animate);
};

interface OffsetRefs extends FrameRefs {
  scrollOffsetRef: RefObject<number>;
  setScrollOffset: (offset: number) => void;
}

interface TweenInput {
  startOffset: number;
  distance: number;
  duration: number;
  startTime: number;
  refs: OffsetRefs;
  onDone: () => void;
}

/** One cubic ease-out frame handler from `startOffset` over `distance`. */
const createTween = ({ startOffset, distance, duration, startTime, refs, onDone }: TweenInput) => {
  const animate = (currentTime: number) => {
    const progress = Math.min((currentTime - startTime) / duration, 1);
    const eased = 1 - (1 - progress) ** 3;
    const newOffset = startOffset + distance * eased;
    refs.scrollOffsetRef.current = newOffset;
    refs.setScrollOffset(newOffset);
    if (progress < 1) {
      refs.animationRef.current = requestAnimationFrame(animate);
      return;
    }
    onDone();
  };
  return animate;
};

interface MomentumState {
  offset: number;
  velocity: number;
}

interface MomentumLimits {
  loopEnabled: boolean;
  minOffset: number;
  maxOffset: number;
  containerHeight: number;
}

/** Past a non-looping edge the offset rubber-bands and the velocity halves. */
const clampToEdges = ({ offset, velocity }: MomentumState, limits: MomentumLimits): MomentumState => {
  if (limits.loopEnabled) {
    return { offset, velocity };
  }
  if (offset < limits.minOffset) {
    return {
      offset: limits.minOffset + rubberBand(offset - limits.minOffset, limits.containerHeight),
      velocity: velocity * 0.5,
    };
  }
  if (offset > limits.maxOffset) {
    return {
      offset: limits.maxOffset + rubberBand(offset - limits.maxOffset, limits.containerHeight),
      velocity: velocity * 0.5,
    };
  }
  return { offset, velocity };
};

/** One momentum frame: decay, advance, then edge handling. */
const stepMomentum = (state: MomentumState, limits: MomentumLimits): MomentumState => {
  const velocity = state.velocity * friction;
  return clampToEdges({ offset: state.offset + velocity, velocity }, limits);
};

/** Reduced motion, an explicit jump, or a distance too small to see all land without a tween. */
const snapsInstantly = (animated: boolean, durationMs: number, distance: number) =>
  !animated || durationMs <= 0 || Math.abs(distance) < 0.5;

interface MomentumLoopInput {
  initialVelocity: number;
  limits: MomentumLimits;
  refs: OffsetRefs;
  onSettle: () => void;
}

/** iOS-style deceleration frame handler: coasts from `initialVelocity` until it falls below `minVelocity`, then settles. */
const createMomentumLoop = ({ initialVelocity, limits, refs, onSettle }: MomentumLoopInput) => {
  let state: MomentumState = {
    offset: refs.scrollOffsetRef.current,
    velocity: initialVelocity * momentumMultiplier,
  };
  const animate = () => {
    state = stepMomentum(state, limits);
    refs.scrollOffsetRef.current = state.offset;
    refs.setScrollOffset(state.offset);
    if (Math.abs(state.velocity) > minVelocity) {
      refs.animationRef.current = requestAnimationFrame(animate);
      return;
    }
    onSettle();
  };
  return animate;
};

interface HitTestInput {
  tapY: number;
  offset: number;
  n: number;
  itemHeight: number;
  paddingItems: number;
  loopEnabled: boolean;
  containerHeight: number;
}

/** The data index of the row whose centre is within one row height of `tapY`, if any. */
interface RowHit {
  dataIndex: number;
  dist: number;
}

const rowExists = (virtualRow: number, n: number, loopEnabled: boolean) =>
  loopEnabled || (virtualRow >= 0 && virtualRow < n);

/** Strictly closer wins, so the first of equally close rows is kept. */
const closerRow = (best: RowHit | undefined, hit: RowHit) => (best === undefined || hit.dist < best.dist ? hit : best);

const closestHit = (hits: RowHit[]) => {
  let best: RowHit | undefined;
  for (const hit of hits) {
    best = closerRow(best, hit);
  }
  return best;
};

const rowHit = (virtualRow: number, { tapY, offset, n, itemHeight, loopEnabled, containerHeight }: HitTestInput) => {
  const { translateY } = getItemTransform(virtualRow, offset, itemHeight, containerHeight);
  return {
    dataIndex: loopEnabled ? modIndex(virtualRow, n) : virtualRow,
    dist: Math.abs(translateY + itemHeight / 2 - tapY),
  };
};

const withinReach = (best: RowHit | undefined, reach: number) =>
  best !== undefined && best.dist <= reach ? best.dataIndex : null;

const hitTestRows = (input: HitTestInput) => {
  const { offset, n, itemHeight, paddingItems, loopEnabled } = input;
  const centerRow = Math.round(offset / itemHeight);
  const rowBuffer = paddingItems + 5;
  const hits: RowHit[] = [];
  for (let virtualRow = centerRow - rowBuffer; virtualRow <= centerRow + rowBuffer; virtualRow += 1) {
    if (rowExists(virtualRow, n, loopEnabled)) {
      hits.push(rowHit(virtualRow, input));
    }
  }
  return withinReach(closestHit(hits), itemHeight);
};

type SyncAction = 'ignore' | 'land' | 'follow' | 'snap';

interface SyncInput {
  index: number;
  mounted: boolean;
  dragging: boolean;
  selectedIndex: number;
  animating: boolean;
}

const controlledSyncAction = ({ index, mounted, dragging, selectedIndex, animating }: SyncInput): SyncAction => {
  if (index === -1) {
    return 'ignore';
  }
  if (!mounted) {
    return 'land';
  }
  // Continuous drag owns the offset — don't fight the pointer.
  if (dragging) {
    return 'follow';
  }
  // Already settled on this value (e.g. onChange echo) — keep offset.
  return index === selectedIndex && !animating ? 'ignore' : 'snap';
};

/** Fires `onItemCross` and a haptic whenever the centre row changes. */
const useItemCross = <T,>(
  items: (T | WheelItem<T>)[],
  n: number,
  liveDataIndex: number,
  onItemCross: ((value: T, index: number) => void) | undefined,
) => {
  const lastCrossIndexRef = useRef<number | null>(null);
  const onItemCrossRef = useRef(onItemCross);
  useLayoutEffect(() => {
    onItemCrossRef.current = onItemCross;
  });
  useEffect(() => {
    if (n === 0) {
      return;
    }
    const previous = lastCrossIndexRef.current;
    lastCrossIndexRef.current = liveDataIndex;
    const item = items[liveDataIndex];
    if (previous === null || previous === liveDataIndex || item === undefined) {
      return;
    }
    onItemCrossRef.current?.(getItemValue(item), liveDataIndex);
    fireSelectionHaptic();
  }, [liveDataIndex, items, n]);
};

interface ControlledSyncInput<T> {
  value: T | undefined;
  items: (T | WheelItem<T>)[];
  selectedIndexRef: RefObject<number>;
  isAnimatingRef: RefObject<boolean>;
  isDraggingRef: RefObject<boolean>;
  setSelectedIndex: (index: number) => void;
  landInstantly: (index: number) => void;
  snapToIndex: (index: number, animated?: boolean) => void;
}

/** Sync from the controlled value — discrete jumps animate; drag stays live. */
const useControlledSync = <T,>({
  value,
  items,
  selectedIndexRef,
  isAnimatingRef,
  isDraggingRef,
  setSelectedIndex,
  landInstantly,
  snapToIndex,
}: ControlledSyncInput<T>) => {
  const hasMountedRef = useRef(false);
  useEffect(() => {
    if (value === undefined) {
      return;
    }
    const index = items.findIndex((item) => getItemValue(item) === value);
    const action = controlledSyncAction({
      index,
      mounted: hasMountedRef.current,
      dragging: isDraggingRef.current,
      selectedIndex: selectedIndexRef.current,
      animating: isAnimatingRef.current,
    });
    if (action === 'land') {
      hasMountedRef.current = true;
      landInstantly(index);
    } else if (action === 'follow') {
      // oxlint-disable-next-line react-doctor/no-pass-live-state-to-parent -- an independent branch: while dragging, only the selected index follows the controlled value
      setSelectedIndex(index);
    } else if (action === 'snap') {
      snapToIndex(index, true);
    }
  }, [value, items, landInstantly, snapToIndex, selectedIndexRef, isAnimatingRef, isDraggingRef, setSelectedIndex]);
};

interface SnapTarget {
  offset: number;
  dataIndex: number;
}

interface RowMath {
  n: number;
  itemHeight: number;
  loopEnabled: boolean;
}

const clampIndex = (index: number, n: number) => Math.max(0, Math.min(index, n - 1));

/** Offset (and data index) that centres `targetIndex`, taking the nearest lap when looping. */
const snapTargetForIndex = ({ n, itemHeight, loopEnabled }: RowMath, currentOffset: number, targetIndex: number) => {
  const clamped = clampIndex(targetIndex, n);
  if (!loopEnabled) {
    return { offset: clamped * itemHeight, dataIndex: clamped } satisfies SnapTarget;
  }
  const targetRow = nearestRowForDataIndex(Math.round(currentOffset / itemHeight), clamped, n);
  return { offset: targetRow * itemHeight, dataIndex: modIndex(targetRow, n) } satisfies SnapTarget;
};

/** Offset (and data index) of the row nearest to `currentOffset`. */
const snapTargetForNearestRow = ({ n, itemHeight, loopEnabled }: RowMath, currentOffset: number) => {
  const row = Math.round(currentOffset / itemHeight);
  if (loopEnabled) {
    return { offset: row * itemHeight, dataIndex: modIndex(row, n) } satisfies SnapTarget;
  }
  const dataIndex = clampIndex(row, n);
  return { offset: dataIndex * itemHeight, dataIndex } satisfies SnapTarget;
};

/** A loop's offset is folded back near zero once a snap settles, so it never grows without bound. */
const settleOffset = ({ n, itemHeight, loopEnabled }: RowMath, offset: number, minRows: number) =>
  loopEnabled && n > minRows ? equivalentOffsetNear(0, offset, n, itemHeight) : offset;

/** Scroll offset, selected row and the refs the animation callbacks read, so none of them close over stale values. */
const useMotionState = () => {
  const [scrollOffset, setScrollOffset] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Keep a ref in sync with scrollOffset to avoid stale closures
  const scrollOffsetRef = useRef(scrollOffset);
  useLayoutEffect(() => {
    scrollOffsetRef.current = scrollOffset;
  });

  const selectedIndexRef = useRef(selectedIndex);
  useLayoutEffect(() => {
    selectedIndexRef.current = selectedIndex;
  });

  const animationRef = useRef<number | null>(null);
  // Cleanup animation on unmount
  useEffect(
    () => () => {
      if (animationRef.current !== null) {
        cancelAnimationFrame(animationRef.current);
      }
    },
    [],
  );

  return {
    scrollOffset,
    setScrollOffset,
    selectedIndex,
    setSelectedIndex,
    scrollOffsetRef,
    selectedIndexRef,
    animationRef,
    isAnimatingRef: useRef(false),
    isDraggingRef: useRef(false),
  };
};

type MotionStateBag = ReturnType<typeof useMotionState>;

interface SnappingInput<T> {
  items: (T | WheelItem<T>)[];
  onChange: ((value: T) => void) | undefined;
  geometry: WheelGeometry;
  state: MotionStateBag;
}

/** Snap to a data index or the nearest row, with a tween (or an instant jump under reduced motion). */
const useSnapping = <T,>({ items, onChange, geometry, state }: SnappingInput<T>) => {
  const { n, itemHeight, loopEnabled, snapDurationMs } = geometry;
  const { setScrollOffset, setSelectedIndex, scrollOffsetRef, animationRef, isAnimatingRef } = state;

  const runSnapComplete = useCallback(
    (finalOffset: number, dataIndex: number) => {
      const safeIdx = clampIndex(dataIndex, n);
      const settled = settleOffset({ n, itemHeight, loopEnabled }, finalOffset, 0);
      scrollOffsetRef.current = settled;
      setScrollOffset(settled);
      setSelectedIndex(safeIdx);
      onChange?.(getItemValue(items[safeIdx]));
      isAnimatingRef.current = false;
    },
    [items, n, onChange, loopEnabled, itemHeight, scrollOffsetRef, setScrollOffset, setSelectedIndex, isAnimatingRef],
  );

  const animateToOffset = useCallback(
    (targetOffset: number, dataIndex: number, animated: boolean) => {
      const startOffset = scrollOffsetRef.current;
      const goal = loopEnabled && n > 0 ? equivalentOffsetNear(startOffset, targetOffset, n, itemHeight) : targetOffset;
      const distance = goal - startOffset;
      if (snapsInstantly(animated, snapDurationMs, distance)) {
        runSnapComplete(goal, dataIndex);
        return;
      }
      const animate = createTween({
        startOffset,
        distance,
        duration: snapDurationMs,
        startTime: performance.now(),
        refs: { scrollOffsetRef, setScrollOffset, animationRef, isAnimatingRef },
        onDone: () => {
          runSnapComplete(goal, dataIndex);
        },
      });
      startFrames({ animationRef, isAnimatingRef }, animate);
    },
    [
      loopEnabled,
      n,
      itemHeight,
      runSnapComplete,
      snapDurationMs,
      scrollOffsetRef,
      setScrollOffset,
      animationRef,
      isAnimatingRef,
    ],
  );

  /** Snap selection to a data index (0..n-1). */
  const snapToIndex = useCallback(
    (targetIndex: number, animated = true) => {
      if (n === 0) {
        return;
      }
      const target = snapTargetForIndex({ n, itemHeight, loopEnabled }, scrollOffsetRef.current, targetIndex);
      animateToOffset(target.offset, target.dataIndex, animated);
    },
    [n, itemHeight, loopEnabled, animateToOffset, scrollOffsetRef],
  );

  /** First paint: land on `index` instantly (no entrance tween from 0). */
  const landInstantly = useCallback(
    (index: number) => {
      setSelectedIndex(index);
      const settled = settleOffset({ n, itemHeight, loopEnabled }, index * itemHeight, 1);
      scrollOffsetRef.current = settled;
      setScrollOffset(settled);
    },
    [itemHeight, loopEnabled, n, scrollOffsetRef, setScrollOffset, setSelectedIndex],
  );

  /** After free scroll, land on the nearest row (drag / wheel / momentum). */
  const snapToNearestRow = useCallback(
    (animated = true) => {
      if (n === 0) {
        return;
      }
      const target = snapTargetForNearestRow({ n, itemHeight, loopEnabled }, scrollOffsetRef.current);
      animateToOffset(target.offset, target.dataIndex, animated);
    },
    [n, itemHeight, loopEnabled, animateToOffset, scrollOffsetRef],
  );

  return { snapToIndex, landInstantly, snapToNearestRow };
};

interface RowGestureInput {
  geometry: WheelGeometry;
  state: MotionStateBag;
  snapToNearestRow: (animated?: boolean) => void;
}

/** Tap hit-testing and the momentum fling that follows a drag. */
const useRowGestures = ({ geometry, state, snapToNearestRow }: RowGestureInput) => {
  const { n, itemHeight, loopEnabled, containerHeight, paddingItems, minOffset, maxOffset, snapDurationMs } = geometry;
  const { setScrollOffset, scrollOffsetRef, animationRef, isAnimatingRef } = state;

  const hitTestDataIndex = useCallback(
    (tapY: number): number | null =>
      n === 0
        ? null
        : hitTestRows({
            tapY,
            offset: scrollOffsetRef.current,
            n,
            itemHeight,
            paddingItems,
            loopEnabled,
            containerHeight,
          }),
    [n, itemHeight, paddingItems, loopEnabled, containerHeight, scrollOffsetRef],
  );

  // Momentum animation (iOS-style deceleration). At animation "none"
  // / PRM there is no coast — jump to the nearest row (Apple Reduce Motion,
  // GOV.UK scroll-behavior:auto, Material spatial-motion off).
  const startMomentum = useCallback(
    (initialVelocity: number) => {
      if (snapDurationMs <= 0) {
        snapToNearestRow(false);
        return;
      }
      const animate = createMomentumLoop({
        initialVelocity,
        limits: { loopEnabled, minOffset, maxOffset, containerHeight },
        refs: { scrollOffsetRef, setScrollOffset, animationRef, isAnimatingRef },
        onSettle: () => {
          snapToNearestRow(true);
        },
      });

      startFrames({ animationRef, isAnimatingRef }, animate);
    },
    [
      loopEnabled,
      minOffset,
      maxOffset,
      containerHeight,
      snapToNearestRow,
      snapDurationMs,
      scrollOffsetRef,
      setScrollOffset,
      animationRef,
      isAnimatingRef,
    ],
  );

  return { hitTestDataIndex, startMomentum };
};

const useWheelMotion = <T,>({ items, value, onChange, onItemCross, geometry }: WheelMotionInput<T>) => {
  const { n, itemHeight, loopEnabled } = geometry;
  const state = useMotionState();
  const { scrollOffset, selectedIndex } = state;

  const liveDataIndex = liveIndexFor(n, loopEnabled, scrollOffset, itemHeight);
  useItemCross(items, n, liveDataIndex, onItemCross);

  const { snapToIndex, landInstantly, snapToNearestRow } = useSnapping({ items, onChange, geometry, state });
  useControlledSync({
    value,
    items,
    selectedIndexRef: state.selectedIndexRef,
    isAnimatingRef: state.isAnimatingRef,
    isDraggingRef: state.isDraggingRef,
    setSelectedIndex: state.setSelectedIndex,
    landInstantly,
    snapToIndex,
  });
  const { hitTestDataIndex, startMomentum } = useRowGestures({ geometry, state, snapToNearestRow });

  return {
    scrollOffset,
    setScrollOffset: state.setScrollOffset,
    selectedIndex,
    liveDataIndex,
    scrollOffsetRef: state.scrollOffsetRef,
    animationRef: state.animationRef,
    isAnimatingRef: state.isAnimatingRef,
    isDraggingRef: state.isDraggingRef,
    snapToIndex,
    snapToNearestRow,
    hitTestDataIndex,
    startMomentum,
  };
};

// ── Input: pointer drag, mouse wheel, keyboard, native pan responder ──

interface WheelPanRefs {
  disabledRef: RefObject<boolean>;
  pointerDownRef: RefObject<(e: WheelPointer) => void>;
  pointerMoveRef: RefObject<(e: WheelPointer) => void>;
  pointerUpRef: RefObject<(e: WheelPointer) => void>;
}

/** Native drag gesture; it reaches the latest handlers through refs so it is created once. */
const createWheelPanResponder = ({ disabledRef, pointerDownRef, pointerMoveRef, pointerUpRef }: WheelPanRefs) =>
  PanResponder.create({
    onStartShouldSetPanResponder: () => !disabledRef.current,
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 1,
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: (evt: GestureResponderEvent) => {
      pointerDownRef.current({
        clientY: evt.nativeEvent.pageY,
        pointerId: 1,
      });
    },
    onPanResponderMove: (evt: GestureResponderEvent) => {
      pointerMoveRef.current({
        clientY: evt.nativeEvent.pageY,
        pointerId: 1,
      });
    },
    onPanResponderRelease: (evt: GestureResponderEvent) => {
      pointerUpRef.current({
        clientY: evt.nativeEvent.pageY,
        pointerId: 1,
        locationY: evt.nativeEvent.locationY,
      });
    },
    onPanResponderTerminate: (evt: GestureResponderEvent) => {
      pointerUpRef.current({
        clientY: evt.nativeEvent.pageY,
        pointerId: 1,
        locationY: evt.nativeEvent.locationY,
      });
    },
  });

interface WheelInputConfig {
  geometry: WheelGeometry;
  disabled: boolean;
  motion: ReturnType<typeof useWheelMotion>;
}

type MotionState = ReturnType<typeof useWheelMotion>;

/** Cancel any running tween or momentum frame. */
const stopAnimation = ({ animationRef, isAnimatingRef }: FrameRefs) => {
  if (animationRef.current !== null) {
    cancelAnimationFrame(animationRef.current);
    isAnimatingRef.current = false;
  }
};

/** A drag resists past a non-looping edge instead of stopping dead. */
const resistEdges = (offset: number, limits: MomentumLimits) =>
  limits.loopEnabled ? offset : clampToEdges({ offset, velocity: 0 }, limits).offset;

const clampOffset = (offset: number, { loopEnabled, minOffset, maxOffset }: MomentumLimits) =>
  loopEnabled ? offset : Math.max(minOffset, Math.min(offset, maxOffset));

/** Normalized to ~60fps; only the last five samples are kept for averaging. */
const recordVelocity = (velocities: number[], deltaY: number, deltaTime: number) => {
  if (deltaTime <= 0) {
    return;
  }
  velocities.push((deltaY / deltaTime) * 16);
  if (velocities.length > 5) {
    velocities.shift();
  }
};

const averageVelocity = (velocities: number[]) =>
  velocities.length === 0 ? 0 : velocities.reduce((a, b) => a + b, 0) / velocities.length;

const containerTop = (container: HTMLDivElement | null) => container?.getBoundingClientRect().top ?? 0;

const capturePointer = (container: HTMLDivElement | null, pointerId: number) => {
  if (isWeb && container) {
    container.setPointerCapture(pointerId);
    container.style.cursor = 'grabbing';
  }
};

const releasePointer = (container: HTMLDivElement | null, pointerId: number, disabled: boolean) => {
  if (!isWeb || !container) {
    return;
  }
  try {
    container.releasePointerCapture(pointerId);
  } catch {
    // already released
  }
  container.style.cursor = wheelCursor(disabled);
};

interface DragRefs {
  lastYRef: RefObject<number>;
  dragDistanceRef: RefObject<number>;
  lastTimeRef: RefObject<number>;
  dragVelocitiesRef: RefObject<number[]>;
}

interface DragInput {
  geometry: WheelGeometry;
  disabled: boolean;
  motion: MotionState;
  containerRef: RefObject<HTMLDivElement | null>;
}

/** Reset the drag bookkeeping for a fresh press. */
const beginDrag = (drag: DragRefs, clientY: number) => {
  drag.lastYRef.current = clientY;
  drag.dragDistanceRef.current = 0;
  drag.lastTimeRef.current = performance.now();
  drag.dragVelocitiesRef.current = [];
};

/** Record a pointer move and return how far it traveled since the last one (positive scrolls forward). */
const trackDragMove = (drag: DragRefs, clientY: number) => {
  const currentTime = performance.now();
  const deltaY = drag.lastYRef.current - clientY;
  drag.dragDistanceRef.current += Math.abs(deltaY);
  recordVelocity(drag.dragVelocitiesRef.current, deltaY, currentTime - drag.lastTimeRef.current);
  drag.lastYRef.current = clientY;
  drag.lastTimeRef.current = currentTime;
  return deltaY;
};

const useDragRefs = (): DragRefs => ({
  lastYRef: useRef(0),
  dragDistanceRef: useRef(0),
  lastTimeRef: useRef(0),
  dragVelocitiesRef: useRef<number[]>([]),
});

/** Pointer down / move / up: a 1:1 drag, a tap-to-center, and a momentum fling on release. */
const usePointerDrag = ({ geometry, disabled, motion, containerRef }: DragInput) => {
  const { loopEnabled, containerHeight, minOffset, maxOffset } = geometry;
  const { setScrollOffset, scrollOffsetRef, isDraggingRef, snapToIndex, snapToNearestRow, hitTestDataIndex } = motion;
  const { startMomentum } = motion;
  const drag = useDragRefs();

  const handlePointerDown = useCallback(
    (e: WheelPointer) => {
      if (disabled) {
        return;
      }
      stopAnimation(motion);
      isDraggingRef.current = true;
      beginDrag(drag, e.clientY);
      capturePointer(containerRef.current, e.pointerId);
    },
    [disabled, motion, isDraggingRef, drag, containerRef],
  );

  const handlePointerMove = useCallback(
    (e: WheelPointer) => {
      if (!isDraggingRef.current || disabled) {
        return;
      }
      const deltaY = trackDragMove(drag, e.clientY);
      const newOffset = resistEdges(scrollOffsetRef.current + deltaY, {
        loopEnabled,
        minOffset,
        maxOffset,
        containerHeight,
      });
      // Update ref immediately so subsequent pointer events use the correct base offset
      // (React 18 may batch multiple setScrollOffset calls, leaving scrollOffsetRef stale)
      scrollOffsetRef.current = newOffset;
      setScrollOffset(newOffset);
    },
    [
      disabled,
      loopEnabled,
      minOffset,
      maxOffset,
      containerHeight,
      isDraggingRef,
      scrollOffsetRef,
      setScrollOffset,
      drag,
    ],
  );

  const handlePointerUp = useCallback(
    (e: WheelPointer) => {
      if (!isDraggingRef.current) {
        return;
      }
      isDraggingRef.current = false;
      releasePointer(containerRef.current, e.pointerId, disabled);

      // iOS: a tap on a visible row snaps that row to center.
      const tapped =
        drag.dragDistanceRef.current < tapSlopPx
          ? hitTestDataIndex(e.locationY ?? e.clientY - containerTop(containerRef.current))
          : null;
      if (tapped !== null) {
        snapToIndex(tapped, true);
        return;
      }

      const velocity = averageVelocity(drag.dragVelocitiesRef.current);
      if (Math.abs(velocity) > minVelocity * 2) {
        startMomentum(velocity);
      } else {
        snapToNearestRow(true);
      }
    },
    [snapToNearestRow, startMomentum, hitTestDataIndex, snapToIndex, disabled, isDraggingRef, containerRef, drag],
  );

  return { handlePointerDown, handlePointerMove, handlePointerUp };
};

type PointerHandler = (e: WheelPointer) => void;

/** The pan responder is created once; it reaches the latest handlers through refs. */
const useNativePan = (disabled: boolean, handlers: Record<'down' | 'move' | 'up', PointerHandler>) => {
  const disabledRef = useRef(disabled);
  const pointerDownRef = useRef(handlers.down);
  const pointerMoveRef = useRef(handlers.move);
  const pointerUpRef = useRef(handlers.up);
  useLayoutEffect(() => {
    disabledRef.current = disabled;
    pointerDownRef.current = handlers.down;
    pointerMoveRef.current = handlers.move;
    pointerUpRef.current = handlers.up;
  });

  return useMemo(() => {
    if (isWeb) {
      return { panHandlers: {} };
    }
    // oxlint-disable-next-line react/refs -- created once; the gesture reaches the latest handlers through these refs when it fires, never during render
    return createWheelPanResponder({ disabledRef, pointerDownRef, pointerMoveRef, pointerUpRef });
  }, []);
};

/** After the wheel stops moving, settle on the nearest row unless a drag or tween took over. */
const scheduleWheelSettle = (animationRef: RefObject<number | null>, settle: () => void) => {
  animationRef.current = requestAnimationFrame(() => {
    setTimeout(settle, 100);
  });
};

/** Mouse wheel: scroll the offset directly, then settle once the wheel goes quiet. */
const useWheelScroll = (
  containerRef: RefObject<HTMLDivElement | null>,
  geometry: WheelGeometry,
  disabled: boolean,
  motion: MotionState,
) => {
  const { loopEnabled, minOffset, maxOffset, containerHeight } = geometry;
  const { setScrollOffset, scrollOffsetRef, animationRef, isAnimatingRef, isDraggingRef, snapToNearestRow } = motion;

  const handleWheel = useCallback(
    (e: ReactWheelEvent | WheelEvent) => {
      if (disabled) {
        return;
      }
      e.preventDefault();
      stopAnimation({ animationRef, isAnimatingRef });
      const newOffset = clampOffset(scrollOffsetRef.current + e.deltaY, {
        loopEnabled,
        minOffset,
        maxOffset,
        containerHeight,
      });
      scrollOffsetRef.current = newOffset;
      setScrollOffset(newOffset);
      scheduleWheelSettle(animationRef, () => {
        if (!isDraggingRef.current && !isAnimatingRef.current) {
          snapToNearestRow(true);
        }
      });
    },
    [
      disabled,
      loopEnabled,
      minOffset,
      maxOffset,
      containerHeight,
      snapToNearestRow,
      animationRef,
      isAnimatingRef,
      isDraggingRef,
      scrollOffsetRef,
      setScrollOffset,
    ],
  );

  // Wheel event with passive: false to allow preventDefault
  useEffect(() => {
    const container = containerRef.current;
    if (!isWeb || !container) {
      return noopCleanup;
    }
    const wheelHandler = (e: WheelEvent) => {
      handleWheel(e);
    };
    // oxlint-disable-next-line github/require-passive-events -- the handler calls preventDefault() to stop page scroll while the wheel is over the picker, which a passive listener forbids
    container.addEventListener('wheel', wheelHandler, { passive: false });

    return () => {
      container.removeEventListener('wheel', wheelHandler);
    };
  }, [handleWheel, containerRef]);
};

const UNIT_KEY_STEP = new Map([
  ['ArrowUp', -1],
  ['k', -1],
  ['ArrowDown', 1],
  ['j', 1],
]);
const PAGE_KEY_STEP = new Map([
  ['PageUp', -1],
  ['PageDown', 1],
]);

const edgeKeyIndex = (key: string, n: number) => {
  if (key === 'Home') {
    return 0;
  }
  return key === 'End' ? n - 1 : undefined;
};

const stepForKey = (key: string, visibleItems: number) => {
  const unit = UNIT_KEY_STEP.get(key);
  if (unit !== undefined) {
    return unit;
  }
  const page = PAGE_KEY_STEP.get(key);
  return page === undefined ? undefined : page * visibleItems;
};

const steppedIndex = (selectedIndex: number, delta: number, n: number, loopEnabled: boolean) =>
  loopEnabled ? modIndex(selectedIndex + delta, n) : Math.max(0, Math.min(selectedIndex + delta, n - 1));

/** The data index a key press should land on, or `undefined` for keys the wheel ignores. */
const keyTargetIndex = (key: string, geometry: WheelGeometry, selectedIndex: number) => {
  const edge = edgeKeyIndex(key, geometry.n);
  if (edge !== undefined) {
    return edge;
  }
  const delta = stepForKey(key, geometry.visibleItems);
  return delta === undefined ? undefined : steppedIndex(selectedIndex, delta, geometry.n, geometry.loopEnabled);
};

const useWheelKeys = (geometry: WheelGeometry, disabled: boolean, motion: MotionState) => {
  const { selectedIndex, snapToIndex } = motion;
  return useCallback(
    (e: ReactKeyboardEvent | KeyboardEvent) => {
      if (disabled) {
        return;
      }
      const target = keyTargetIndex(e.key, geometry, selectedIndex);
      if (target === undefined) {
        return;
      }
      e.preventDefault();
      snapToIndex(target);
    },
    [disabled, geometry, selectedIndex, snapToIndex],
  );
};

const useWheelInput = ({ geometry, disabled, motion }: WheelInputConfig) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const { handlePointerDown, handlePointerMove, handlePointerUp } = usePointerDrag({
    geometry,
    disabled,
    motion,
    containerRef,
  });
  const panResponder = useNativePan(disabled, {
    down: handlePointerDown,
    move: handlePointerMove,
    up: handlePointerUp,
  });
  useWheelScroll(containerRef, geometry, disabled, motion);
  const handleKeyDown = useWheelKeys(geometry, disabled, motion);

  return {
    containerRef,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleKeyDown,
    panHandlers: panResponder.panHandlers,
  };
};

// ── Rendering ─────────────────────────────────────────────────

interface WheelRowModel {
  virtualRow: number;
  dataIndex: number;
  isSelected: boolean;
  transform: ReturnType<typeof getItemTransform>;
  content: ReactNode;
}

/** Virtual rows to paint: the whole circle neighborhood when looping, else the visible window. */
const visibleRowsFor = (geometry: WheelGeometry, scrollOffset: number): { virtualRow: number; dataIndex: number }[] => {
  const { n, loopEnabled, itemHeight, paddingItems, containerHeight } = geometry;
  if (n === 0) {
    return [];
  }
  if (loopEnabled) {
    const centerRow = Math.round(scrollOffset / itemHeight);
    const rowBuffer = paddingItems + 5;
    const list: { virtualRow: number; dataIndex: number }[] = [];
    for (let vr = centerRow - rowBuffer; vr <= centerRow + rowBuffer; vr += 1) {
      list.push({ virtualRow: vr, dataIndex: modIndex(vr, n) });
    }
    return list;
  }
  const start = Math.max(0, Math.floor(scrollOffset / itemHeight) - paddingItems - 1);
  const end = Math.min(n - 1, Math.ceil((scrollOffset + containerHeight) / itemHeight) + paddingItems + 1);
  return Array.from({ length: end - start + 1 }, (_, i) => {
    const virtualRow = start + i;
    return { virtualRow, dataIndex: virtualRow };
  });
};

const DefaultWheelItem = ({
  label,
  size,
  color,
  knobProps,
}: {
  label: string;
  size: SizeTokens;
  color: 'color10' | 'color11' | 'color12';
  knobProps: KnobProps;
}) => (
  <Text
    {...knobProps.body}
    fontSize={size}
    color={color}
    numberOfLines={1}
    maxWidth="100%"
    paddingHorizontal="2"
    ellipsizeMode="tail">
    {label}
  </Text>
);

const WebWheelRows = ({ rows, itemHeight }: { rows: readonly WheelRowModel[]; itemHeight: number }) =>
  rows.map(({ virtualRow, dataIndex, isSelected, transform, content }) => (
    <div
      key={`${dataIndex}-${virtualRow}`}
      data-testid="wheel-item"
      data-index={dataIndex}
      data-selected={isSelected ? true : undefined}
      aria-hidden={isSelected ? undefined : true}
      style={{
        ...webRowBaseStyle,
        height: itemHeight,
        transform: `translateY(${transform.translateY}px) rotateX(${transform.rotateX}deg) scale(${transform.scale})`,
        opacity: transform.opacity,
      }}>
      {content}
    </div>
  ));

const NativeWheelRows = ({ rows, itemHeight }: { rows: readonly WheelRowModel[]; itemHeight: number }) =>
  rows.map(({ virtualRow, dataIndex, isSelected, transform, content }) => (
    <View
      key={`${dataIndex}-${virtualRow}`}
      position="absolute"
      left={0}
      right={0}
      height={itemHeight}
      alignItems="center"
      justifyContent="center"
      opacity={transform.opacity}
      pointerEvents="none"
      y={transform.translateY}
      scale={transform.scale}
      rotateX={`${transform.rotateX}deg`}
      data-testid="wheel-item"
      data-index={dataIndex}
      data-selected={isSelected ? true : undefined}>
      {content}
    </View>
  ));

/** Screen-reader text of the selected row, or nothing when the selection is out of range. */
const valueTextFor = <T,>(items: (T | WheelItem<T>)[], selectedIndex: number): string | undefined => {
  const item = items[selectedIndex];
  return item === undefined ? undefined : getItemLabel(item);
};

const wheelGeometry = ({
  n,
  itemHeight,
  visibleItems,
  loop,
  snapDurationMs,
}: {
  n: number;
  itemHeight: number;
  visibleItems: number;
  loop: boolean;
  snapDurationMs: number;
}): WheelGeometry => ({
  n,
  itemHeight,
  visibleItems,
  loopEnabled: loop && n > 1,
  containerHeight: itemHeight * visibleItems,
  paddingItems: Math.floor(visibleItems / 2),
  minOffset: 0,
  maxOffset: n > 0 ? (n - 1) * itemHeight : 0,
  snapDurationMs,
});

/** Beyond this rotation a row is edge-on to the viewer and is not painted. */
const MAX_ROW_ROTATION_DEG = 85;

const buildWheelRows = <T,>({
  renderRows,
  scrollOffset,
  geometry,
  liveDataIndex,
  items,
  renderItem,
  size,
  disabled,
  knobProps,
}: {
  renderRows: { virtualRow: number; dataIndex: number }[];
  scrollOffset: number;
  geometry: WheelGeometry;
  liveDataIndex: number;
  items: (T | WheelItem<T>)[];
  renderItem: WheelProps<T>['renderItem'];
  size: SizeTokens;
  disabled: boolean;
  knobProps: KnobProps;
}): WheelRowModel[] => {
  const rows: WheelRowModel[] = [];
  for (const { virtualRow, dataIndex } of renderRows) {
    const transform = getItemTransform(virtualRow, scrollOffset, geometry.itemHeight, geometry.containerHeight);
    if (Math.abs(transform.rotateX) <= MAX_ROW_ROTATION_DEG) {
      const isSelected = dataIndex === liveDataIndex;
      const item = items[dataIndex];
      const content =
        renderItem === undefined ? (
          <DefaultWheelItem
            label={getItemLabel(item)}
            size={size}
            color={itemColor(disabled, isSelected)}
            knobProps={knobProps}
          />
        ) : (
          renderItem(getItemValue(item), dataIndex, isSelected)
        );
      rows.push({ virtualRow, dataIndex, isSelected, transform, content });
    }
  }
  return rows;
};

// ── Wheel Component ───────────────────────────────────────────

type WheelInput = ReturnType<typeof useWheelInput>;
type WheelHandlers = Pick<WheelInput, 'handlePointerDown' | 'handlePointerMove' | 'handlePointerUp' | 'handleKeyDown'>;

interface WheelSurfaceProps {
  rows: readonly WheelRowModel[];
  itemHeight: number;
  containerHeight: number;
  paddingItems: number;
  disabled: boolean;
  disabledAttr: true | undefined;
}

interface WebWheelSurfaceProps extends WheelSurfaceProps {
  containerRef: WheelInput['containerRef'];
  handlers: WheelHandlers;
  ariaLabel: string | undefined;
  n: number;
  selectedIndex: number;
  valueText: string | undefined;
}

const WebWheelSurface = ({
  containerRef,
  handlers,
  rows,
  itemHeight,
  containerHeight,
  disabled,
  disabledAttr,
  ariaLabel,
  n,
  selectedIndex,
  valueText,
}: WebWheelSurfaceProps) => (
  <div
    ref={containerRef}
    className="mp1-wheel-wrapper"
    tabIndex={disabled ? -1 : 0}
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a drag/wheel/keyboard picker over absolutely positioned rows; <input type="range"> cannot host them
    role="slider"
    aria-label={ariaLabel ?? t('Value picker')}
    aria-orientation="vertical"
    aria-valuemin={0}
    aria-valuemax={Math.max(0, n - 1)}
    aria-valuenow={selectedIndex}
    aria-valuetext={valueText}
    aria-disabled={disabledAttr}
    data-disabled={disabledAttr}
    style={{
      width: '100%',
      height: containerHeight,
      position: 'relative',
      perspective: `${perspectivePx}px`,
      perspectiveOrigin: 'center center',
      overflow: 'hidden',
      userSelect: 'none',
      touchAction: 'none',
      cursor: wheelCursor(disabled),
      ...wheelMaskStyle,
    }}
    onPointerDown={handlers.handlePointerDown}
    onPointerMove={handlers.handlePointerMove}
    onPointerUp={handlers.handlePointerUp}
    onPointerCancel={handlers.handlePointerUp}
    onKeyDown={handlers.handleKeyDown}
    data-testid="wheel-wrapper">
    <WebWheelRows
      rows={rows}
      itemHeight={itemHeight}
    />
  </div>
);

const NativeWheelSurface = ({
  panHandlers,
  rows,
  itemHeight,
  containerHeight,
  paddingItems,
  disabled,
  disabledAttr,
}: WheelSurfaceProps & { panHandlers: WheelInput['panHandlers'] }) => (
  <View
    width="100%"
    height={containerHeight}
    position="relative"
    overflow="hidden"
    cursor={wheelCursor(disabled)}
    data-testid="wheel-wrapper"
    data-disabled={disabledAttr}
    aria-disabled={disabledAttr}
    // SAFETY: RN PanResponder handlers receive the same native responder event Tamagui
    // forwards; v3 only re-declares that event type (readonly touch arrays).
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
    {...(panHandlers as Pick<GetProps<typeof View>, keyof GestureResponderHandlers>)}>
    <NativeWheelRows
      rows={rows}
      itemHeight={itemHeight}
    />
    <WheelEdgeFade height={paddingItems * itemHeight} />
  </View>
);

export const Wheel = <T = string | number,>(props: WheelProps<T>) => {
  const {
    items,
    value,
    onChange,
    visibleItems = 5,
    itemHeight: itemHeightProp,
    width: widthProp,
    renderItem,
    disabled = false,
    size: sizeProp,
    loop = false,
    highlightEdges = 'all',
    flex,
    onItemCross,
    'aria-label': ariaLabel,
  } = props;
  const { knobProps } = useResolvedKnobs();
  const size = fontSizeFor(sizeProp, knobProps.size);
  // Row geometry rides nestedControl (density-aware, 32px at medium — iOS
  // UIPickerView item extent). Explicit itemHeight ejects.
  const itemHeight = itemHeightProp ?? knobProps.nestedControl.px ?? 32;
  const columnWidth = widthProp ?? defaultColumnWidth;
  ensureWheelFocusStyles();
  // Discrete snaps (keyboard / controlled value) tween; drag stays 1:1.
  // knobProps.transition is undefined at animation "none" (which also carries
  // prefers-reduced-motion) — snaps must JUMP then, not fall back to a tween.
  const snapDurationMs = snapDurationFor(knobProps.transition);

  const geometry = wheelGeometry({ n: items.length, itemHeight, visibleItems, loop, snapDurationMs });
  const { n, containerHeight, paddingItems } = geometry;

  const motion = useWheelMotion({ items, value, onChange, onItemCross, geometry });
  const { scrollOffset, selectedIndex, liveDataIndex } = motion;
  const { containerRef, panHandlers, ...handlers } = useWheelInput({ geometry, disabled, motion });

  const highlightStyle = highlightBandStyle(highlightEdges, knobProps.borderRadius.borderRadius, knobProps.pointy);
  const rows = buildWheelRows({
    renderRows: visibleRowsFor(geometry, scrollOffset),
    scrollOffset,
    geometry,
    liveDataIndex,
    items,
    renderItem,
    size,
    disabled,
    knobProps,
  });
  const stretches = flex !== undefined && flex !== 0;
  const disabledAttr: true | undefined = disabled ? true : undefined;
  const surfaceProps = { rows, itemHeight, containerHeight, paddingItems, disabled, disabledAttr };

  return (
    <WheelContainer
      height={containerHeight}
      width={stretches ? '100%' : columnWidth}
      minWidth={stretches ? 0 : columnWidth}
      flex={flex}
      data-testid="wheel"
      data-disabled={disabledAttr}
      aria-disabled={disabledAttr}
      opacity={1}>
      {/* iOS 14+ selection fill — selected=fill, never hairline borders */}
      <SelectionIndicator
        className={knobProps.borderRadius.className}
        backgroundColor="color4"
        top={paddingItems * itemHeight}
        height={itemHeight}
        style={highlightStyle}
        data-testid="wheel-selection"
      />

      {/* Interactive container */}
      {isWeb ? (
        <WebWheelSurface
          {...surfaceProps}
          containerRef={containerRef}
          handlers={handlers}
          ariaLabel={ariaLabel}
          n={n}
          selectedIndex={selectedIndex}
          valueText={valueTextFor(items, selectedIndex)}
        />
      ) : (
        <NativeWheelSurface
          {...surfaceProps}
          panHandlers={panHandlers}
        />
      )}
    </WheelContainer>
  );
};

// ── Sub-components for composition ────────────────────────────

Wheel.Item = WheelItemContainer;

export type WheelContainerProps = GetProps<typeof WheelContainer>;
export type WheelItemProps = GetProps<typeof WheelItemContainer>;
