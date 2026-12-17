/**
 * Knob-aware Carousel.
 *
 * Nested hue is opt-in: this module does not wrap a tint surface.
 * Viewport clips via `containerRadius`. Slides size from the
 * measured scroll viewport. Arrow chrome rides size-recipe
 * fragments + R-BINARY radius and A-STATE fill.
 */

import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react';
import { zIndex } from '@repo/forms';
import { MIN_PRESS_TARGET, pressTargetHitSlop, pressTargetStyle, useResolvedKnobs } from '@repo/theme';
import type { ComponentProps, KeyboardEvent, ReactNode, RefObject } from 'react';
import { useState, useRef, useCallback, useEffect, Children } from 'react';
import type { ViewStyle } from 'react-native';
import type { GetProps, ScrollView as TamaguiScrollView, TamaguiElement } from 'tamagui';
import { View, XStack, getTokens, isWeb, styled } from 'tamagui';

import { DotIndicator } from '../DotIndicator';
import { useDirection } from '../hooks/use-direction';
import { ScrollView } from '../ScrollView';
import { useTranslation } from '../shared/i18n';
import { withInterp } from '../shared/t';

// ── Types ─────────────────────────────────────────────────────

// Web-only scroll-snap CSS that react-native-web forwards but ViewStyle omits.
interface WebTrackStyle extends ViewStyle {
  scrollSnapType: 'x mandatory';
  scrollBehavior?: 'auto';
}

export interface CarouselProps {
  children: ReactNode;
  /** Show navigation arrows */
  showArrows?: boolean;
  /** Show dot indicators */
  showDots?: boolean;
  /** Auto-play interval in milliseconds (0 to disable) */
  autoPlay?: number;
  /** Loop back to start when reaching the end */
  loop?: boolean;
  /** Gap between items */
  gap?: number | string;
  /** Called when the active slide changes */
  onSlideChange?: (index: number) => void;
  /** Initial slide index */
  initialSlide?: number;
}

// ── Ring the painted arrow, never the viewport or the 44px hit box ─
// Embla / Polaris / Apple: the halo follows the perceived control (the
// circle), keyboard-only (`:focus-visible`). Chip dismiss uses the same
// parent-focus → child-ring split; this sheet is local because the shared
// composite CSS rings the node that carries the class, not its descendant.

const ARROW_RING_STYLE_ID = 'mp-carousel-arrow-ring';

const ensureCarouselArrowRing = () => {
  if (!isWeb || typeof document === 'undefined') {
    return;
  }
  if (document.querySelector(`#${ARROW_RING_STYLE_ID}`)) {
    return;
  }
  const tag = document.createElement('style');
  tag.id = ARROW_RING_STYLE_ID;
  tag.textContent = `.mp-carousel-arrow:focus,
.mp-carousel-arrow:focus-visible {
  outline: none !important;
}
.mp-carousel-arrow:focus-visible .mp-carousel-arrow-visual {
  outline: 2px solid var(--outlineColor, var(--c-outlineColor, CanvasText)) !important;
  outline-offset: 2px !important;
}`;
  document.head.append(tag);
};

const spaceTokenPx = (token: string): number | undefined => {
  // SAFETY: getTokens().space is a string-keyed token map whose entries expose a numeric `val`; unknown keys read as undefined
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- token map is typed per known key; arbitrary prop keys need a string index view
  const space = getTokens().space as Record<string, { val?: number } | undefined>;
  return space[token]?.val;
};

const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

const isTypingTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (TYPING_TAGS.has(target.tagName) || target.isContentEditable);

// ── Styled components ─────────────────────────────────────────

const CarouselContainer = styled(View, {
  name: 'Carousel',
  position: 'relative',
  width: '100%',
  overflow: 'hidden',
});

const CarouselStage = styled(View, {
  name: 'CarouselStage',
  position: 'relative',
  width: '100%',
});

const CarouselSlide = styled(View, {
  name: 'CarouselSlide',
  flexShrink: 0,
});

// Press-floor: the interactive element is a transparent
// absolute target floored at 44×44 (house pressTarget* channel); the painted
// circle (ArrowVisual) keeps its knob-driven visual size centered inside.
// A-STATE hover/press fill lives on the visual (SF-CONTROL), never as
// untokened scale on the hit box. This node never paints a ring —
// `:focus-visible` forwards it to ArrowVisual.
const ArrowButton = styled(View, {
  name: 'CarouselArrow',
  position: 'absolute',
  top: '50%',
  transform: [{ translateY: '-50%' }],
  // Local tier top (Axiom 14): arrows float over slides within the carousel.
  zIndex: zIndex.localTop,
  alignItems: 'center',
  justifyContent: 'center',
  backgroundColor: 'transparent',
  cursor: 'pointer',
  outlineWidth: 0,
  focusStyle: {
    outlineWidth: 0,
  },
  focusVisibleStyle: {
    outlineWidth: 0,
  },
  variants: {
    disabled: {
      true: {
        cursor: 'not-allowed',
      },
    },
  } as const,
});

const ArrowVisual = styled(View, {
  name: 'CarouselArrowVisual',
  alignItems: 'center',
  justifyContent: 'center',
});

const DotsWrapper = styled(View, {
  name: 'CarouselDotsWrapper',
  alignItems: 'center',
});

// ── Arrow ─────────────────────────────────────────────────────

const getArrowGeometry = (size: number, pointy: boolean) => {
  // Press-floor target around the painted circle; the edge inset shifts so
  // the circle still sits 8px from the container edge (clamped ≥0 so the
  // enlarged target never hangs off the stage).
  const targetSize = Math.max(size, MIN_PRESS_TARGET);
  return {
    size,
    targetSize,
    edgeInset: Math.max(0, 8 - Math.round((targetSize - size) / 2)),
    hitSlop: pressTargetHitSlop(size),
    // Arrows are R-BINARY (spec Carousel anatomy): square in the radius `none`
    // world, a full circle at every other value. The fixed 1000 arc was
    // knob-dead — an undeclared knob-immune shape the old geometric sweep
    // silently read as an identity circle.
    radius: pointy ? 0 : 1000,
  };
};

const arrowInteractionProps = (
  enabled: boolean,
  onPress: () => void,
  setHovered: (hovered: boolean) => void,
  setPressed: (pressed: boolean) => void,
) => ({
  onPress: enabled ? onPress : undefined,
  // Keyboard floor (Axiom 12): div[role=button] gets no native
  // focus or Enter/Space activation — supply both. Ring is CSS on
  // the visual, not this hit box and not the viewport.
  tabIndex: enabled ? 0 : -1,
  onKeyDown: (e: KeyboardEvent) => {
    if ((e.key === 'Enter' || e.key === ' ') && enabled) {
      e.preventDefault();
      onPress();
    }
  },
  onHoverIn: () => {
    if (enabled) {
      setHovered(true);
    }
  },
  onHoverOut: () => {
    setHovered(false);
  },
  onPressIn: () => {
    if (enabled) {
      setPressed(true);
    }
  },
  onPressOut: () => {
    setPressed(false);
  },
});

interface CarouselArrowProps {
  side: 'prev' | 'next';
  physicalSide: 'left' | 'right';
  enabled: boolean;
  label: string;
  Glyph: typeof CaretLeftIcon;
  onPress: () => void;
  geometry: ReturnType<typeof getArrowGeometry>;
  knobs: ReturnType<typeof useResolvedKnobs>;
}

const CarouselArrow = ({ side, physicalSide, enabled, label, Glyph, onPress, geometry, knobs }: CarouselArrowProps) => {
  const { knobProps, control, disabledState } = knobs;
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);
  const { onPress: pressHandler, ...interaction } = arrowInteractionProps(enabled, onPress, setHovered, setPressed);
  return (
    <ArrowButton
      {...{ [physicalSide]: geometry.edgeInset }}
      className="mp-carousel-arrow"
      disabled={!enabled}
      {...pressTargetStyle()}
      width={geometry.targetSize}
      height={geometry.targetSize}
      hitSlop={geometry.hitSlop}
      transition={knobProps.transition}
      {...(enabled ? undefined : disabledState.chromeKnobProps)}
      onPress={pressHandler}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View is a cross-platform pressable, not a DOM <button>; role plus the keyboard handler below carry the semantics
      role="button"
      aria-label={label}
      aria-disabled={!enabled || undefined}
      data-carousel-arrow={side}
      {...interaction}>
      <ArrowVisual
        className="mp-carousel-arrow-visual"
        width={geometry.size}
        height={geometry.size}
        {...knobProps.surface}
        {...(hovered ? control.hoverKnobProps : undefined)}
        {...(pressed && enabled ? control.pressKnobProps : undefined)}
        // Surface is SF-CONTROL; radius stays R-BINARY (after the spread).
        borderRadius={geometry.radius}
        transition={knobProps.transition}
        data-carousel-arrow-visual={side}>
        <Glyph {...knobProps.controlIcon} />
      </ArrowVisual>
    </ArrowButton>
  );
};

interface CarouselArrowsProps {
  canGoPrev: boolean;
  canGoNext: boolean;
  goPrev: () => void;
  goNext: () => void;
  geometry: CarouselArrowProps['geometry'];
  knobs: CarouselArrowProps['knobs'];
}

const CarouselArrows = ({ canGoPrev, canGoNext, goPrev, goNext, geometry, knobs }: CarouselArrowsProps) => {
  const { t } = useTranslation();
  // In RTL the slide track flows right-to-left, so "previous" lives on the
  // physical right and "next" on the physical left. Both the anchoring side
  // and the glyph mirror together (glyph swap keyed on useDirection — the
  // one mechanism for directional chrome): each edge button keeps pointing
  // outward, toward the slide it navigates to. Semantics (labels, disabled)
  // stay bound to the prev/next action, not the physical side.
  const isRTL = useDirection() === 'rtl';
  return (
    <>
      <CarouselArrow
        side="prev"
        physicalSide={isRTL ? 'right' : 'left'}
        enabled={canGoPrev}
        label={t('Previous slide')}
        Glyph={isRTL ? CaretRightIcon : CaretLeftIcon}
        onPress={goPrev}
        geometry={geometry}
        knobs={knobs}
      />
      <CarouselArrow
        side="next"
        physicalSide={isRTL ? 'left' : 'right'}
        enabled={canGoNext}
        label={t('Next slide')}
        Glyph={isRTL ? CaretLeftIcon : CaretRightIcon}
        onPress={goNext}
        geometry={geometry}
        knobs={knobs}
      />
    </>
  );
};

// ── Carousel Component ────────────────────────────────────────

const slideStyle = { scrollSnapAlign: 'start' };

const clampSlideIndex = (index: number, slideCount: number, loop: boolean) => {
  if (!loop) {
    return Math.max(0, Math.min(index, slideCount - 1));
  }
  if (index >= slideCount) {
    return 0;
  }
  return index < 0 ? slideCount - 1 : index;
};

/** Paging state: active index, programmatic snaps and scroll-synced index (pitch = slideWidth + gap). */
const useCarouselPaging = ({
  trackRef,
  slideCount,
  slideWidth,
  gapPx,
  loop,
  animateSnaps,
  initialSlide,
  onSlideChange,
}: {
  trackRef: RefObject<TamaguiScrollView | null>;
  slideCount: number;
  slideWidth: number;
  gapPx: number;
  loop: boolean;
  animateSnaps: boolean;
  initialSlide: number;
  onSlideChange: CarouselProps['onSlideChange'];
}) => {
  const [activeIndex, setActiveIndex] = useState(initialSlide);
  const scrollToSlide = useCallback(
    (index: number) => {
      if (!trackRef.current) {
        return;
      }
      if (index < 0 || index >= slideCount) {
        return;
      }
      const offset = index * (slideWidth + gapPx);
      trackRef.current.scrollTo({ x: offset, animated: animateSnaps });
    },
    [trackRef, slideCount, slideWidth, gapPx, animateSnaps],
  );

  const goToSlide = useCallback(
    (index: number) => {
      const targetIndex = clampSlideIndex(index, slideCount, loop);
      setActiveIndex(targetIndex);
      scrollToSlide(targetIndex);
      onSlideChange?.(targetIndex);
    },
    [slideCount, loop, scrollToSlide, onSlideChange],
  );

  const goNext = useCallback(() => {
    goToSlide(activeIndex + 1);
  }, [activeIndex, goToSlide]);
  const goPrev = useCallback(() => {
    goToSlide(activeIndex - 1);
  }, [activeIndex, goToSlide]);

  // Handle scroll to update active index (pitch = slideWidth + gap)
  const handleScroll = useCallback(
    (event: { nativeEvent: { contentOffset: { x: number } } }) => {
      const scrollX = event.nativeEvent.contentOffset.x;
      if (slideWidth === 0) {
        return;
      }
      const newIndex = Math.round(scrollX / (slideWidth + gapPx));
      if (newIndex !== activeIndex && newIndex >= 0 && newIndex < slideCount) {
        setActiveIndex(newIndex);
        onSlideChange?.(newIndex);
      }
    },
    [activeIndex, slideCount, onSlideChange, slideWidth, gapPx],
  );

  // Anchor the active slide whenever geometry changes: the first measure
  // (which also lands `initialSlide` — activeIndex starts there), a resize
  // re-measure, or a gap change. Index offsets are only valid at the pitch
  // they were computed for, so re-derive and snap without animating.
  const activeIndexRef = useRef(activeIndex);
  useEffect(() => {
    activeIndexRef.current = activeIndex;
  });
  useEffect(() => {
    if (slideWidth === 0 || slideCount === 0 || !trackRef.current) {
      return;
    }
    const index = Math.max(0, Math.min(activeIndexRef.current, slideCount - 1));
    trackRef.current.scrollTo({ x: index * (slideWidth + gapPx), animated: false });
  }, [trackRef, slideWidth, gapPx, slideCount]);

  return { activeIndex, goToSlide, goNext, goPrev, handleScroll };
};

const isFocusInside = (root: TamaguiElement | null) =>
  isWeb && typeof document !== 'undefined' && root instanceof HTMLElement && root.contains(document.activeElement);

// Auto-play is A-CONTINUOUS: stop at animation none / PRM (Carousel
// invariant). Manual paging still works; it just jumps. Embla Autoplay +
// W3C APG: pause while hovered or while focus is inside the carousel.
const useAutoPlay = (
  autoPlay: number,
  animateSnaps: boolean,
  goNext: () => void,
  hoverPauseRef: RefObject<boolean>,
  rootRef: RefObject<TamaguiElement | null>,
) => {
  // oxlint-disable-next-line react-doctor/effect-needs-cleanup -- the returned cleanup clears the interval whenever one was armed
  useEffect(() => {
    const timer =
      autoPlay > 0 && animateSnaps
        ? setInterval(() => {
            if (hoverPauseRef.current || isFocusInside(rootRef.current)) {
              return;
            }
            goNext();
          }, autoPlay)
        : null;
    return () => {
      if (timer !== null) {
        clearInterval(timer);
      }
    };
  }, [autoPlay, goNext, animateSnaps, hoverPauseRef, rootRef]);
};

// Embla keyboard plugin / Polaris Pagination previousKeys+nextKeys / APG:
// arrows page the strip; Home/End jump the ends. Logical (RTL swaps the
// painted sides, not the keys).
const useRegionKeyDown = (
  goPrev: () => void,
  goNext: () => void,
  goToSlide: (index: number) => void,
  slideCount: number,
) =>
  useCallback(
    (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) {
        return;
      }
      const actions = new Map<string, () => void>([
        ['ArrowLeft', goPrev],
        ['ArrowRight', goNext],
        [
          'Home',
          () => {
            goToSlide(0);
          },
        ],
        [
          'End',
          () => {
            goToSlide(slideCount - 1);
          },
        ],
      ]);
      const action = actions.get(e.key);
      if (action) {
        e.preventDefault();
        action();
      }
    },
    [goPrev, goNext, goToSlide, slideCount],
  );

const CarouselSlides = ({
  children,
  slideWidth,
  slideCount,
}: {
  children: ReactNode;
  slideWidth: number;
  slideCount: number;
}) => {
  const { t } = useTranslation();
  // oxlint-disable-next-line react/no-react-children -- Children.map flattens fragments/arrays so each slide gets its own snap target
  return Children.map(children, (child, index) => (
    <CarouselSlide
      // oxlint-disable-next-line react-doctor/no-array-index-as-key -- slides are anonymous children with no id; order is the identity
      key={index}
      // Measured-viewport width, never a percentage; slides
      // stay content-sized only for the pre-measure frame.
      width={slideWidth > 0 ? slideWidth : undefined}
      style={slideStyle}
      aria-roledescription="slide"
      aria-label={withInterp(t('Slide {{number}} of {{total}}'), {
        number: index + 1,
        total: slideCount,
      })}
      data-carousel-slide={index}>
      {child}
    </CarouselSlide>
  ));
};

const useCarouselRefs = () => ({
  trackRef: useRef<TamaguiScrollView | null>(null),
  hoverPauseRef: useRef(false),
  rootRef: useRef<TamaguiElement | null>(null),
});

// Scroll-offset math needs the gap in px — the slide pitch is slideWidth + gap.
// Space tokens resolve the way DotIndicator's do.
// oxlint-disable-next-line anti-slop/no-runtime-typeof -- `gap` is a public number | token-string prop; there is no I/O boundary to parse at
const gapToPx = (gap: number | string): number => (typeof gap === 'number' ? gap : (spaceTokenPx(gap) ?? 0));

// Defeat inherited `scroll-behavior: smooth` when the knob is off.
const trackStyleFor = (animateSnaps: boolean): WebTrackStyle =>
  animateSnaps ? { scrollSnapType: 'x mandatory' } : { scrollSnapType: 'x mandatory', scrollBehavior: 'auto' };

const CarouselDots = ({
  slideCount,
  activeIndex,
  goToSlide,
  paddingVertical,
  transition,
}: {
  slideCount: number;
  activeIndex: number;
  goToSlide: (index: number) => void;
  paddingVertical: ComponentProps<typeof DotsWrapper>['paddingVertical'];
  transition: ComponentProps<typeof DotIndicator>['transition'];
}) => (
  <DotsWrapper paddingVertical={paddingVertical}>
    <DotIndicator
      total={slideCount}
      activeIndex={activeIndex}
      onChange={goToSlide}
      transition={transition}
    />
  </DotsWrapper>
);

export const Carousel = (props: CarouselProps) => {
  const {
    children,
    showArrows = true,
    showDots = true,
    autoPlay = 0,
    loop = false,
    gap: gapProp,
    onSlideChange,
    initialSlide = 0,
  } = props;
  const { t } = useTranslation();
  const knobs = useResolvedKnobs({
    component: 'Carousel',
  });
  const { knobProps } = knobs;
  ensureCarouselArrowRing();
  // Inter-slide gap follows the space knob fragment (SP-GAP); an explicit
  // `gap` prop ejects. Arrow chrome follows the size-recipe fragments
  // (visual height/icon), not a parallel sizeRecipeForToken call.
  // Press target stays floored at 44 (MIN_PRESS_TARGET vs visual).
  const gap = gapProp ?? knobProps.gap.gap;
  const gapPx = gapToPx(gap);
  const arrowGeometry = getArrowGeometry(knobProps.control.height, knobProps.pointy);
  const { trackRef, hoverPauseRef, rootRef } = useCarouselRefs();
  // oxlint-disable-next-line react/no-react-children -- counts slides across fragments/arrays the same way Children.map indexes them
  const slideCount = Children.count(children);
  // SLIDE-VIEWPORT-WIDTH: slides size from the MEASURED scroll viewport,
  // so the measurement is state (slides re-render on measure/resize). On web a
  // slide's `width="100%"` resolves against the track's CONTENT size, not the
  // clipping viewport — N fixed-width slides inflate to N×W each and slides
  // 2..N land beyond max scroll while the dots animate at nothing.
  const [slideWidth, setSlideWidth] = useState(0);

  // knobProps.transition resolves to undefined at animation "none" (incl.
  // prefers-reduced-motion) — slide snaps must jump instead of smooth-scroll.
  // GOV.UK / WCAG C39: programmatic paging uses behavior auto; no momentum
  // coast. Do not re-read the media query here — the knob already carries it.
  const animateSnaps = Boolean(knobProps.transition);
  const trackStyle = trackStyleFor(animateSnaps);
  const { activeIndex, goToSlide, goNext, goPrev, handleScroll } = useCarouselPaging({
    trackRef,
    slideCount,
    slideWidth,
    gapPx,
    loop,
    animateSnaps,
    initialSlide,
    onSlideChange,
  });
  useAutoPlay(autoPlay, animateSnaps, goNext, hoverPauseRef, rootRef);

  const canGoPrev = loop || activeIndex > 0;
  const canGoNext = loop || activeIndex < slideCount - 1;

  const handleRegionKeyDown = useRegionKeyDown(goPrev, goNext, goToSlide, slideCount);
  const multiple = slideCount > 1;

  return (
    <View
      ref={rootRef}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View does not render <section>; role plus aria-roledescription carry the carousel landmark
      role="region"
      aria-roledescription="carousel"
      aria-label={t('Carousel')}
      data-density={knobProps.density}
      data-size={knobProps.size}
      // Tamagui forwards onKeyDown/onHoverIn/onHoverOut at runtime; the
      // RN-flavored View prop type omits them.
      {...{
        onKeyDown: handleRegionKeyDown,
        onHoverIn: () => {
          hoverPauseRef.current = true;
        },
        onHoverOut: () => {
          hoverPauseRef.current = false;
        },
      }}>
      {/* Embla: arrows are siblings of the clipping viewport so the
          halo is not severed by overflow:hidden (Apple focus-halo on the
          control, not the scroller). */}
      <CarouselStage>
        <CarouselContainer
          {...knobProps.borderRadius}
          borderWidth={0}
          data-media-tile="carousel">
          <ScrollView
            ref={trackRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={trackStyle}
            onScroll={handleScroll}
            scrollEventThrottle={16}
            onLayout={(e) => {
              setSlideWidth(e.nativeEvent.layout.width);
            }}
            tabIndex={-1}
            // The viewport is not a control. Never a keyboard stop,
            // never a UA outline — rings live on arrows and dots.
            outlineWidth={0}
            outlineStyle="none"
            focusStyle={{ outlineWidth: 0, outlineStyle: 'none' }}
            focusVisibleStyle={{ outlineWidth: 0, outlineStyle: 'none' }}
            {...{ dataSet: { carouselTrack: 'true' } }}>
            <XStack {...(gapProp == null ? knobProps.gap : { gap: gapProp })}>
              <CarouselSlides
                slideWidth={slideWidth}
                slideCount={slideCount}>
                {children}
              </CarouselSlides>
            </XStack>
          </ScrollView>
        </CarouselContainer>

        {showArrows && multiple && (
          <CarouselArrows
            canGoPrev={canGoPrev}
            canGoNext={canGoNext}
            goPrev={goPrev}
            goNext={goNext}
            geometry={arrowGeometry}
            knobs={knobs}
          />
        )}
      </CarouselStage>

      {showDots && multiple && (
        <CarouselDots
          slideCount={slideCount}
          activeIndex={activeIndex}
          goToSlide={goToSlide}
          paddingVertical={knobProps.gap.gap}
          transition={knobProps.transition}
        />
      )}
    </View>
  );
};

// ── Sub-components for composition ────────────────────────────

Carousel.Slide = CarouselSlide;

export type CarouselContainerProps = GetProps<typeof CarouselContainer>;
export type CarouselSlideProps = GetProps<typeof CarouselSlide>;
