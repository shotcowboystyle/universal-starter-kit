import { CheckIcon } from '@phosphor-icons/react';
import {
  FOCUS_VISIBLE_RING,
  MIN_PRESS_TARGET,
  ensureKeyboardModalityTracking,
  radiusClassProps,
  useReadableTextOn,
  useResolvedKnobs,
  wasKeyboardFocus,
} from '@repo/theme';
import { useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import type { GetProps, TamaguiElement, TransitionProp } from 'tamagui';
import { View, XStack, getTokens, isWeb, styled } from 'tamagui';

import { componentColors } from '../component-colors';
import { useTranslation } from '../shared/i18n';
import { withInterp } from '../shared/t';

// ── Types ─────────────────────────────────────────────────────

/**
 * Which IDIOM the strip paints — never a size of its own.
 *
 * - `dots` — carousel page control: idle circles, active a short capsule
 *   (iOS UIPageControl + Linear/Stripe worm, not a 3× caterpillar).
 * - `pills` — always capsules; idle is a short pill, active a longer one.
 * - `bars` — progress-TICK idiom: the mark takes the scale's `bar` metric
 *   and never carries a completion badge (a tick is not a badge).
 *
 * **The mark's size resolves through exactly one channel**, in this order:
 * 1. the host's pin — `dotSize` / `activeDotSize`;
 * 2. otherwise the size knob's scale (`dotGeometryMap`), read at the metric
 *    the idiom selects.
 *
 * That single rule is why `<Pagination variant="bars">` is chunkier than a
 * bare `<DotIndicator variant="bars">`: the pager PINS a larger step, because
 * its strip sits on a rail between 44px controls. Same idiom, one channel,
 * two sizes — `bars` does not name a second geometry.
 */
export type DotVariant = 'dots' | 'bars' | 'pills';

/**
 * What the dots stand for. The two idioms differ only in a11y vocabulary:
 * a carousel marks its current slide (`aria-current="true"`, "Go to item N"),
 * a wizard marks its current step (`aria-current="step"`, "Go to step N").
 */
export type DotIdiom = 'item' | 'step';

export interface DotIndicatorProps {
  /** Total number of dots */
  total: number;
  /** Current active index (0-based) */
  activeIndex: number;
  /** Called when a dot is clicked */
  onChange?: (index: number) => void;
  /** Visual variant */
  variant?: DotVariant;
  /** Gap between dots */
  gap?: number | string;
  /** Disable interaction */
  disabled?: boolean;
  /** Indices already completed — painted in the completion ramp with a check */
  completedSteps?: Set<number>;
  /** A11y vocabulary: carousel position (default) or wizard progress */
  idiom?: DotIdiom;
  /** Seat the strip on a filled capsule rail (the wizard/pager chrome) */
  rail?: boolean;
  /** Painted dot size; defaults to the size knob's geometry */
  dotSize?: number | string;
  /** Painted width of the active dot; defaults to the size knob's geometry */
  activeDotSize?: number | string;
  /** Named transition tweening the active dot's geometry and color */
  transition?: TransitionProp;
  /**
   * Name of the per-dot state attribute (`active` / `idle`). Hosts that
   * publish their own DOM contract pass theirs — Pagination keeps
   * `data-pagination-dot`, which probes and specs already assert against.
   */
  dotStateAttribute?: string;
}

// ── Knob mappings ─────────────────────────────────────────────

// SP-GAP: space knob moves only the inter-item gap;
// medium keeps the previous $2.
const dotGapMap = new Map([
  ['small', '$1'],
  ['medium', '$2'],
  ['large', '$3'],
]);

// R-PILL items scale their geometry with the size knob (spec:526-528);
// medium keeps the previous 8/6/24 geometry.
//
// This table is the ONLY place an unpinned mark's pixels are defined: the
// idiom picks `dot` or `bar`, the size knob picks the row. A host that needs
// another size pins one (`dotSize`/`activeDotSize`) rather than declaring a
// second geometry under a variant name.
const dotGapFor = (space: string) => dotGapMap.get(space) ?? '$2';

const DEFAULT_GEOMETRY = { dot: 8, bar: 6, active: 24 };
const dotGeometryMap = new Map([
  ['$3', { dot: 6, bar: 5, active: 18 }],
  ['$4', DEFAULT_GEOMETRY],
  ['$5', { dot: 10, bar: 8, active: 30 }],
]);

/**
 * Smallest dot that can legibly hold the completion checkmark. The tick idiom
 * never carries one at ANY size — that is what makes it a tick rather than a
 * badge — so the size floor only guards the badge-capable idioms.
 */
const CHECK_MIN_DOT = 8;

/**
 * Instagram / Swiper `dynamicBullets` window: five marks, distance scale,
 * the rest collapse. Long carousels stay compact instead of a 10-dot ruler.
 */
const WINDOW = 5;

/** Resolve a size token (`$0.75`) or raw px to the number the press-target math needs. */
const tokenPx = (group: 'size' | 'space', key: string): number | undefined => {
  // SAFETY: Tamagui token groups are objects keyed by token name whose entries carry a numeric `val`; unknown keys read as undefined
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- token groups are typed per known key; arbitrary prop keys need a string-index view
  const tokens = getTokens()[group] as Record<string, { val?: number } | undefined>;
  return tokens[key]?.val;
};

const sizePx = (value: number | string | undefined, fallback: number): number => {
  if (value === undefined) {
    return fallback;
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- public number | token-string prop; there is no I/O boundary to parse at
  if (typeof value === 'number') {
    return value;
  }
  return tokenPx('size', value) ?? fallback;
};

const idleMarkWidth = (variant: DotVariant, itemSize: number, activeSize: number): number => {
  if (variant === 'pills') {
    return Math.round(itemSize * 2.25);
  }
  // Tick: wider than tall when unpinned; Pagination's 24×24 pin is unchanged
  // because `max(itemSize, 0.55×active)` keeps the pin when itemSize is chunky.
  if (variant === 'bars') {
    return Math.max(itemSize, Math.round(activeSize * 0.55));
  }
  return itemSize;
};

const activeMarkWidth = (variant: DotVariant, itemSize: number, geometryActive: number): number => {
  // Unpinned carousel dots: a short capsule (~2×), not a 3× worm. Host pins
  // (Pagination 28×8 / 36×24) still win via `sizePx(activeDotSize, …)`.
  if (variant === 'dots') {
    return Math.round(itemSize * 2);
  }
  if (variant === 'pills') {
    return Math.round(itemSize * 3);
  }
  return geometryActive;
};

const windowRange = (active: number, total: number): [number, number] => {
  if (total <= WINDOW) {
    return [0, Math.max(0, total - 1)];
  }
  const half = Math.floor(WINDOW / 2);
  let start = active - half;
  let end = active + half;
  if (start < 0) {
    end -= start;
    start = 0;
  }
  if (end > total - 1) {
    start -= end - (total - 1);
    end = total - 1;
  }
  return [Math.max(0, start), end];
};

const windowScale = (index: number, active: number, start: number, end: number, total: number): number => {
  if (total <= WINDOW) {
    return 1;
  }
  if (index < start || index > end) {
    return 0;
  }
  const dist = Math.abs(index - active);
  if (dist === 0) {
    return 1;
  }
  if (dist === 1) {
    return 0.72;
  }
  return 0.48;
};

const isRtl = (node: Element | null): boolean => {
  if (typeof document === 'undefined') {
    return false;
  }
  const fromNode = node?.closest('[dir]')?.getAttribute('dir');
  const dir = fromNode != null && fromNode !== '' ? fromNode : document.documentElement.dir;
  return dir === 'rtl';
};

// ── Styled components ─────────────────────────────────────────

const DotsContainer = styled(XStack, {
  name: 'DotIndicator',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '$2',
  // Outer +2px focus ring on the painted mark must not clip at the strip edge.
  overflow: 'visible',
  variants: {
    // A rail seats the strip on a filled capsule instead of the page. It is a
    // variant of the strip rather than host chrome because the rail and the
    // idle dot color are ONE decision: idle dots have to step up the ramp to
    // stay visible on the rail's fill, and split across two files that pairing
    // drifts.
    rail: {
      true: {
        backgroundColor: componentColors.interactive.background,
        // R-PILL: the rail is a capsule at every radius value,
        // like the dots it holds.
        ...radiusClassProps('R-PILL', 'DotIndicator rail'),
        borderRadius: '$10',
      },
    },
  } as const,
});

// Press-floor: the painted dot stays tiny (6–10px) but the
// press target is a transparent wrapper floored at 44px tall via the house
// pressTarget* channel (grown box + negative outset). The horizontal target
// is pitch-limited: it extends only ~half the inter-dot gap each side so
// adjacent enlarged targets never overlap (overlapping targets are their own
// defect — same trade WCAG 2.5.8 makes for dense dot strips).
const DotTarget = styled(View, {
  name: 'DotTarget',
  alignItems: 'center',
  justifyContent: 'center',
  backgroundColor: 'transparent',
  overflow: 'visible',
  borderRadius: 1000,
  // The 44px hit box is not the perceived control (Chip ✕ rule). Rest,
  // mouse-focus, and :focus-visible paint no ring here — the ring rides the
  // painted mark via FOCUS_VISIBLE_RING when wasKeyboardFocus().
  outlineWidth: 0,
  outlineStyle: 'none' as const,
  focusStyle: { outlineWidth: 0, outlineStyle: 'none' as const },
  focusVisibleStyle: { outlineWidth: 0, outlineStyle: 'none' as const },
});

const Dot = styled(View, {
  name: 'Dot',
  // R-PILL: an ornamental dot is a circle at every radius
  // value — the knob moves its size, never its shape — so it declares the
  // class the `radius:none` sweep licenses it under.
  ...radiusClassProps('R-PILL', 'DotIndicator dot'),
  // Centers the completion checkmark; inert for the empty dots.
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 1000,
  backgroundColor: componentColors.indicator.inactive,
  hoverStyle: {
    backgroundColor: componentColors.indicator.hover,
  },
  variants: {
    active: {
      true: {
        // The active dot is the selected mark, so it carries the accent
        // (it read $color9 neutral — indistinguishable from idle chrome).
        backgroundColor: componentColors.indicator.selected,
      },
    },
    // No `variant` geometry here: the mark's width/height are always passed
    // explicitly from the one size channel below, so a per-variant pixel table
    // on the styled component could only ever be a second, silently-losing
    // definition of the same thing (it already disagreed with the scale at
    // size knob `$3`, where a tick is 5px, not 6).
    disabled: {
      true: {
        opacity: 0.5,
      },
    },
  } as const,
});

const MOTION_STYLE = {
  transition:
    'width var(--mp-transition, 200ms) ease, height var(--mp-transition, 200ms) ease, background-color var(--mp-transition, 200ms) ease, transform var(--mp-transition, 200ms) ease',
};

const dotCursorFor = (interactive: boolean, disabled: boolean) => {
  if (interactive) {
    return 'pointer';
  }
  return disabled ? 'not-allowed' : 'default';
};

// Idle chrome steps up the ramp on a rail so the dot still separates from the
// capsule fill it sits on.
const restingFillFor = (isCompleted: boolean, rail: boolean) => {
  if (isCompleted) {
    return componentColors.indicator.completed;
  }
  return rail ? componentColors.indicator.track : componentColors.indicator.inactive;
};

// ── DotIndicator Component ────────────────────────────────────

/** Arrow/Home/End keys → next index (RTL flips the arrows). */
const DOT_KEY_TARGETS = new Map<string, (index: number, total: number, rtl: boolean) => number>([
  ['ArrowRight', (index, _total, rtl) => index + (rtl ? -1 : 1)],
  ['ArrowLeft', (index, _total, rtl) => index + (rtl ? 1 : -1)],
  ['Home', () => 0],
  ['End', (_index, total) => total - 1],
]);

interface DotMarkLayout {
  total: number;
  clampedActive: number;
  winStart: number;
  winEnd: number;
  activeSize: number;
  idleWidth: number;
  itemSize: number;
  slopX: number;
  outsetY: number;
  isTick: boolean;
  rail: boolean;
  disabled: boolean;
  motion: DotIndicatorProps['transition'];
  motionStyle: typeof MOTION_STYLE | undefined;
  dotStateAttribute: string;
  onCompleted: ReturnType<typeof useReadableTextOn>;
  dotCursor: ReturnType<typeof dotCursorFor>;
}

interface DotMarkProps {
  index: number;
  activeIndex: number;
  completed: boolean;
  kbRing: boolean;
  layout: DotMarkLayout;
  ariaLabel: string;
  currentValue: string;
  onPress: (() => void) | undefined;
  targetProps: ReturnType<ReturnType<typeof useDotTargets>['dotTargetProps']>;
}

/** Painted size of one mark: the window scale shrinks it, scale 0 hides it. */
const markSize = (index: number, activeIndex: number, layout: DotMarkLayout) => {
  const { total, clampedActive, winStart, winEnd, activeSize, idleWidth, itemSize } = layout;
  const isActive = index === activeIndex;
  const scale = windowScale(index, clampedActive, winStart, winEnd, total);
  return {
    isActive,
    hidden: scale === 0,
    dotWidth: Math.max(1, Math.round((isActive ? activeSize : idleWidth) * scale)),
    dotHeight: Math.max(1, Math.round(itemSize * scale)),
  };
};

// Only the NON-selected fills are computed here. The selected mark
// stays on the `active` variant so no later prop can paint over the
// accent — the failure mode this component was fixed for.
const restingDotProps = (isActive: boolean, isCompleted: boolean, rail: boolean) => {
  if (isActive) {
    return null;
  }
  const restingFill = restingFillFor(isCompleted, rail);
  return {
    backgroundColor: restingFill,
    // A completed dot and a rail dot both hold their fill on
    // hover: the neutral hover step is PALER than either, so
    // the page-level hover would read as a dim.
    ...(isCompleted || rail ? { hoverStyle: { backgroundColor: restingFill } } : undefined),
  };
};

const DotCheck = ({ ink }: { ink: DotMarkLayout['onCompleted'] }) => (
  <CheckIcon
    size={8}
    color={ink ?? '$color1'}
    weight="bold"
    data-check-ink={ink ?? '$color1'}
  />
);

const DotMark = (allProps: DotMarkProps) => {
  const { index, activeIndex, completed, kbRing, layout, ariaLabel, currentValue, onPress, targetProps } = allProps;
  const { slopX, outsetY, isTick, rail, itemSize } = layout;
  const { isActive, hidden, dotWidth, dotHeight } = markSize(index, activeIndex, layout);
  // Completion is what a step ALREADY did; the current step outranks it.
  const isCompleted = !isActive && completed;
  const showCheck = isCompleted && !isTick && itemSize >= CHECK_MIN_DOT;
  return (
    <DotTarget
      display={hidden ? 'none' : 'flex'}
      width={dotWidth + slopX * 2}
      minHeight={MIN_PRESS_TARGET}
      marginHorizontal={-slopX}
      marginVertical={-outsetY}
      zIndex={kbRing ? 1 : undefined}
      cursor={layout.dotCursor}
      onPress={onPress}
      aria-label={ariaLabel}
      data-dot-index={String(index)}
      data-dot-hidden={hidden ? 'true' : undefined}
      aria-current={isActive ? currentValue : undefined}
      {...targetProps}>
      <Dot
        active={isActive}
        {...restingDotProps(isActive, isCompleted, rail)}
        width={dotWidth}
        height={dotHeight}
        disabled={layout.disabled}
        transition={layout.motion}
        style={layout.motionStyle}
        {...(kbRing ? FOCUS_VISIBLE_RING : { outlineWidth: 0 })}
        {...{ [layout.dotStateAttribute]: isActive ? 'active' : 'idle' }}
        data-mark-width={String(dotWidth)}
        data-mark-height={String(dotHeight)}
        data-dot-ring={kbRing ? 'true' : undefined}>
        {showCheck && <DotCheck ink={layout.onCompleted} />}
      </Dot>
    </DotTarget>
  );
};

const useDotLayout = (allProps: DotIndicatorProps) => {
  const {
    total,
    activeIndex,
    onChange,
    variant = 'dots',
    gap: gapProp,
    disabled = false,
    rail = false,
    dotSize,
    activeDotSize,
    transition,
    dotStateAttribute = 'data-dot-state',
  } = allProps;
  const { knobProps } = useResolvedKnobs();
  const onCompleted = useReadableTextOn(componentColors.indicator.completed);
  // Consumer gap ejects; otherwise the space knob drives the inter-item gap.
  const gap = gapProp ?? dotGapFor(knobProps.space);
  const geometry = dotGeometryMap.get(knobProps.sizeToken) ?? DEFAULT_GEOMETRY;
  // The tick idiom (`bars`) is ONE flag: it picks the scale's thinner metric
  // AND withholds the completion badge, so the name cannot come to mean one
  // thing for size and another for badging.
  const isTick = variant === 'bars';
  // A host may pin the painted geometry (Pagination's token sizes); otherwise
  // the size knob drives it. Pin first, scale second — one channel.
  const itemSize = sizePx(dotSize, isTick ? geometry.bar : geometry.dot);
  const activeSize = sizePx(activeDotSize, activeMarkWidth(variant, itemSize, geometry.active));
  const idleWidth = idleMarkWidth(variant, itemSize, activeSize);

  // Horizontal slop is capped at just under half the resolved gap so two
  // enlarged targets keep ≥1px of dead space between them.
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- `gap` is a public number | token-string prop; there is no I/O boundary to parse at
  const gapPx = typeof gap === 'number' ? gap : (tokenPx('space', gap) ?? 7);
  const slopX = Math.max(0, Math.floor((gapPx - 1) / 2));
  const outsetY = Math.max(0, Math.ceil((MIN_PRESS_TARGET - itemSize) / 2));

  const interactive = !disabled && onChange !== undefined;
  // Motion gates on the resolved animation knob (undefined at "none"
  // / prefers-reduced-motion). Host `transition` may name the tween but cannot
  // re-enable motion the knob turned off.
  const motion = knobProps.transition === undefined ? undefined : (transition ?? knobProps.transition);
  // Discrete jumps tween the indicator; the explicit CSS shorthand is
  // the belt-and-suspenders arm for the web driver, which only picks up
  // Tamagui's named transition on some props.
  const motionStyle = motion === undefined ? undefined : MOTION_STYLE;

  const clampedActive = Math.min(Math.max(0, activeIndex), Math.max(0, total - 1));
  const [winStart, winEnd] = windowRange(clampedActive, total);

  const layout: DotMarkLayout = {
    total,
    clampedActive,
    winStart,
    winEnd,
    activeSize,
    idleWidth,
    itemSize,
    slopX,
    outsetY,
    isTick,
    rail,
    disabled,
    motion,
    motionStyle,
    dotStateAttribute,
    onCompleted,
    dotCursor: dotCursorFor(interactive, disabled),
  };

  return { layout, gap, interactive, knobProps };
};

const useDotTargets = ({
  rootRef,
  total,
  onChange,
  interactive,
  disabled,
}: {
  rootRef: RefObject<TamaguiElement | null>;
  total: number;
  onChange: DotIndicatorProps['onChange'];
  interactive: boolean;
  disabled: boolean;
}) => {
  const [kbFocusIndex, setKbFocusIndex] = useState<number | null>(null);
  const focusMark = (index: number) => {
    requestAnimationFrame(() => {
      const root = rootRef.current;
      if (isWeb && root instanceof HTMLElement) {
        root.querySelector<HTMLElement>(`[data-dot-index="${index}"]`)?.focus();
      }
    });
  };

  const moveTo = (index: number) => {
    const next = Math.min(Math.max(0, index), total - 1);
    onChange?.(next);
    focusMark(next);
  };

  const handleDotKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onChange?.(index);
      return;
    }
    const target = DOT_KEY_TARGETS.get(e.key)?.(index, total, isRtl(e.currentTarget));
    if (target !== undefined) {
      e.preventDefault();
      moveTo(target);
    }
  };

  const dotTargetProps = (index: number) => {
    if (interactive) {
      return {
        role: 'button' as const,
        tabIndex: 0,
        onFocus: () => {
          // Native has no pointer-vs-keyboard split; any focus rings.
          if (!isWeb || wasKeyboardFocus()) {
            setKbFocusIndex(index);
          }
        },
        onBlur: () => {
          setKbFocusIndex((prev) => (prev === index ? null : prev));
        },
        onKeyDown: (e: KeyboardEvent) => {
          handleDotKeyDown(e, index);
        },
      };
    }
    return disabled ? { role: 'button' as const } : undefined;
  };

  return { kbFocusIndex, dotTargetProps };
};

export const DotIndicator = (allProps: DotIndicatorProps) => {
  const { total, activeIndex, onChange, disabled = false, completedSteps, idiom = 'item', rail = false } = allProps;
  const { t } = useTranslation();
  const rootRef = useRef<TamaguiElement | null>(null);
  if (isWeb) {
    ensureKeyboardModalityTracking();
  }
  const { layout, gap, interactive, knobProps } = useDotLayout(allProps);
  const { kbFocusIndex, dotTargetProps } = useDotTargets({ rootRef, total, onChange, interactive, disabled });
  const isStep = idiom === 'step';
  const label = isStep ? t('Go to step {{number}}') : t('Go to item {{number}}');
  const currentValue = isStep ? 'step' : 'true';

  return (
    <DotsContainer
      ref={rootRef}
      gap={gap}
      rail={rail}
      {...(interactive ? ({ role: 'group' } as const) : undefined)}
      {...(rail ? { paddingHorizontal: knobProps.panelPadding.padding, height: knobProps.sizeToken } : undefined)}>
      {Array.from({ length: total }).map((_, index) => (
        <DotMark
          key={index}
          index={index}
          activeIndex={activeIndex}
          completed={completedSteps?.has(index) === true}
          kbRing={kbFocusIndex === index}
          layout={layout}
          ariaLabel={withInterp(label, { number: index + 1 })}
          currentValue={currentValue}
          onPress={
            interactive
              ? () => {
                  onChange?.(index);
                }
              : undefined
          }
          targetProps={dotTargetProps(index)}
        />
      ))}
    </DotsContainer>
  );
};

export type DotsContainerProps = GetProps<typeof DotsContainer>;
export type DotProps = GetProps<typeof Dot>;
