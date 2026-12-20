import { isWeb } from '@repo/platform';
import { transitionProps, useResolvedKnobs } from '@repo/theme';
import type { ReactNode, RefObject } from 'react';
import { forwardRef, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
// tamagui 2.0.0-rc dropped the StackProps alias; YStackProps is the same shape.
import type { TamaguiElement, TransitionProp, YStackProps as StackProps } from 'tamagui';
import { View } from 'tamagui';

import type { ViewLayoutEvent } from '../shared/layout-event';

/**
 * AnimateHeight — the house auto-height primitive.
 *
 * CSS cannot transition to `height: auto` — intrinsic (content-driven) height
 * changes snap no matter what `transition` is set, because height never
 * appears as an interpolable value. This container measures its content
 * (ResizeObserver on web, onLayout on native) and drives a NUMERIC `height`
 * through the house `transition` token on web. The RN driver cannot tween
 * layout props (Axiom 4), so native uses intrinsic height while open and
 * unmounts closed content immediately, without waiting for a measurement.
 *
 * Two modes:
 *  - follower (no `open` prop): always mounted; height tracks the content's
 *    intrinsic height, so content that grows or shrinks while visible tweens
 *    instead of snapping.
 *  - collapsible (`open: boolean`): `false` tweens to 0 and unmounts children
 *    once the collapse settles (immediately when nothing can tween, e.g.
 *    reduced motion or no measurement yet); `true` remounts children and
 *    tweens 0 → measured height, then keeps following content changes.
 *
 * Reduced motion is respected CONDITIONALLY: the transition resolves through
 * the knob system (`useResolvedKnobs`), which is `undefined` under OS
 * `prefers-reduced-motion` or `animation="none"` — heights then apply
 * instantly, with no decorative tween, but state changes still land.
 *
 * Padding belongs INSIDE children (or on a wrapper around this component):
 * the measured box is the children's wrapper, so padding on AnimateHeight
 * itself would be excluded from the animated height.
 */
export interface AnimateHeightProps extends Omit<StackProps, 'height' | 'children'> {
  /**
   * Collapsible mode. Omit entirely for follower mode (height always tracks
   * content). `false` collapses to 0 and unmounts children at rest.
   */
  open?: boolean;
  children?: ReactNode;
}

/**
 * Conservative settle time (ms) per house transition token, for unmounting
 * after the collapse tween. Keep in sync with the token vocabulary in
 * public/theme/src/theme/animations (css timings AND spring physics): values
 * cover the native spring tails, which outlast the fixed css durations — on
 * web the box is already clipped to 0 by then, so the later unmount is
 * invisible.
 */
const settleTable = new Map<TransitionProp, number>([
  ['snappy', 300],
  ['quick', 450],
  ['bouncy', 800],
  ['medium', 600],
  ['tooltip', 700],
  ['gentle', 900],
  ['slow', 1100],
  ['lazy', 1300],
]);

/**
 * Settle time before finalizing (unmounting / releasing a clamp) — token
 * settle + buffer. Exported for siblings that sequence work after a height
 * tween (e.g. CodeBlock's reveal releases its maxHeight clamp on settle).
 */
// oxlint-disable-next-line react-doctor/only-export-components -- settleMs is a shared pure helper consumed by CodeBlock and forms/Slider; moving it would change the public import path
export const settleMs = (transition: TransitionProp | undefined): number => {
  if (transition == null || transition === '') {
    return 0;
  }
  const ms = settleTable.get(transition);
  // Non-string TransitionProp shapes (arrays/objects) fall back like an
  // unknown token name.
  return (ms ?? 600) + 80;
};

interface HeightRefs {
  /** Set on closed → open: hold height 0 until the first measurement so the expand tweens 0 → px instead of snapping to auto. */
  openingRef: RefObject<boolean>;
  measuredRef: RefObject<number | null>;
}

/**
 * Children stay mounted through the exit tween, then unmount at rest.
 *
 * Adjusts state during render (React's usePrevious pattern) so children
 * mount in the SAME commit `open` flips true, and stay mounted for the
 * exit tween when it flips false.
 */
const useExiting = ({
  collapsible,
  open,
  openingRef,
}: {
  collapsible: boolean;
  open: boolean | undefined;
  openingRef: RefObject<boolean>;
}) => {
  const [exiting, setExiting] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  if (collapsible && open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      // Hold at 0 until measurement only when children were unmounted (at
      // rest). Re-opening mid-exit keeps the existing measurement — the
      // observer will not re-fire for unchanged content — so the drive
      // effect retargets it directly and the tween reverses in place.
      // oxlint-disable-next-line react/refs -- intentional render-phase write inside the usePrevious state-adjust block so children mount in the same commit
      openingRef.current = !exiting;
      setExiting(false);
    } else {
      // oxlint-disable-next-line react/refs -- intentional render-phase write inside the usePrevious state-adjust block
      openingRef.current = false;
      setExiting(true);
    }
  }
  return [exiting, setExiting] as const;
};

/** Web: ResizeObserver on the content wrapper — fires on observe (initial measure) and on any intrinsic size change while mounted. */
const useContentObserver = (
  innerRef: RefObject<TamaguiElement | null>,
  enabled: boolean,
  handleMeasuredRef: RefObject<(height: number) => void>,
) => {
  useLayoutEffect(() => {
    const node = innerRef.current;
    const canObserve = isWeb && enabled && typeof ResizeObserver !== 'undefined';
    const observer =
      canObserve && node instanceof HTMLElement
        ? new ResizeObserver(() => {
            // getBoundingClientRect keeps fractional text heights exact.
            handleMeasuredRef.current(node.getBoundingClientRect().height);
          })
        : null;
    if (observer !== null && node instanceof HTMLElement) {
      observer.observe(node);
    }
    return () => {
      observer?.disconnect();
    };
  }, [enabled, innerRef, handleMeasuredRef]);
};

/** Drive the open/close targets after commit. */
const useHeightTargets = ({
  collapsible,
  open,
  clearPending,
  refs,
  transitionRef,
  setDisplayHeight,
  setExiting,
}: {
  collapsible: boolean;
  open: boolean | undefined;
  clearPending: () => void;
  refs: HeightRefs & { unmountTimerRef: RefObject<ReturnType<typeof setTimeout> | null> };
  transitionRef: RefObject<TransitionProp | undefined>;
  setDisplayHeight: (height: number) => void;
  setExiting: (exiting: boolean) => void;
}) => {
  const { openingRef, measuredRef, unmountTimerRef } = refs;
  // oxlint-disable-next-line react-doctor/effect-needs-cleanup -- clearPending (run on unmount by the effect below) owns unmountTimerRef
  useEffect(() => {
    if (!collapsible) {
      return;
    }
    clearPending();
    if (open) {
      // Opening from closed holds 0 until measurement (openingRef); if a
      // measurement already exists (close interrupted mid-tween), retarget
      // it immediately so the tween reverses from wherever it is.
      if (!openingRef.current && measuredRef.current != null) {
        // oxlint-disable-next-line react-doctor/no-pass-live-state-to-parent -- setDisplayHeight is the owning hook's own state setter, handed down for the open/close drive
        setDisplayHeight(measuredRef.current);
      }
      return;
    }
    // Closing: tween px → 0, then unmount at rest. When nothing can tween
    // (no transition token — reduced motion — or no real measurement, as in
    // non-layout test environments), finalize immediately. The transition is
    // read through a ref at close time only — mid-tween knob changes should
    // not restart the exit timer.
    setDisplayHeight(0);
    const closeTransition = transitionRef.current;
    const canTween = Boolean(closeTransition) && (measuredRef.current ?? 0) > 0;
    if (canTween) {
      unmountTimerRef.current = setTimeout(() => {
        unmountTimerRef.current = null;
        setExiting(false);
      }, settleMs(closeTransition));
    } else {
      setExiting(false);
    }
  }, [
    collapsible,
    open,
    clearPending,
    openingRef,
    measuredRef,
    unmountTimerRef,
    transitionRef,
    setDisplayHeight,
    setExiting,
  ]);

  useEffect(() => clearPending, [clearPending]);
};

const useHeightRefs = () => ({
  measuredRef: useRef<number | null>(null),
  openingRef: useRef(false),
  unmountTimerRef: useRef<ReturnType<typeof setTimeout> | null>(null),
  rafRef: useRef<number | null>(null),
  innerRef: useRef<TamaguiElement | null>(null),
});

/** Measurement plumbing: pending-work cleanup, the measured-height handler and the native onLayout source. */
const useHeightMeasure = ({
  collapsible,
  open,
  transition,
  refs,
  setDisplayHeight,
}: {
  collapsible: boolean;
  open: boolean | undefined;
  transition: TransitionProp | undefined;
  refs: ReturnType<typeof useHeightRefs>;
  setDisplayHeight: (height: number) => void;
}) => {
  const { measuredRef, openingRef, unmountTimerRef, rafRef } = refs;
  const clearPending = useCallback(() => {
    if (unmountTimerRef.current != null) {
      clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, [unmountTimerRef, rafRef]);

  const handleMeasured = useCallback(
    (height: number) => {
      measuredRef.current = height;
      // Closing (or closed): the target stays 0 — ignore content measures.
      if (collapsible && !open) {
        return;
      }
      if (openingRef.current) {
        openingRef.current = false;
        // Double rAF: guarantee the browser paints the height-0 frame
        // before the target lands, or the 0 → px tween never runs.
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null;
            setDisplayHeight(height);
          });
        });
        return;
      }
      setDisplayHeight(height);
    },
    [collapsible, open, measuredRef, openingRef, rafRef, setDisplayHeight],
  );
  const handleMeasuredRef = useRef(handleMeasured);
  const transitionRef = useRef(transition);
  // Declared before the observer effect so it runs first and the observer never sees a stale callback.
  useLayoutEffect(() => {
    handleMeasuredRef.current = handleMeasured;
    transitionRef.current = transition;
  });

  // Native: onLayout on the content wrapper is the measurement source.
  const onInnerLayout = useCallback((event: ViewLayoutEvent) => {
    handleMeasuredRef.current(event.nativeEvent.layout.height);
  }, []);

  return { clearPending, transitionRef, handleMeasuredRef, onInnerLayout };
};

type HeightTransition = Parameters<typeof useHeightMeasure>[0]['transition'];

/** Measurement, open/close sequencing and visibility for the web height tween. */
const useAnimateHeightState = ({ open, transition }: { open: boolean | undefined; transition: HeightTransition }) => {
  const collapsible = open !== undefined;

  // null = natural (auto) height: initial open/follower render before the
  // first measurement, so there is never a flash of collapsed content.
  const [displayHeight, setDisplayHeight] = useState<number | null>(collapsible && !open ? 0 : null);
  const refs = useHeightRefs();
  const [exiting, setExiting] = useExiting({ collapsible, open, openingRef: refs.openingRef });

  const shouldRenderChildren = !collapsible || open || exiting;
  const atRestClosed = collapsible && !open && !exiting;

  const { clearPending, transitionRef, handleMeasuredRef, onInnerLayout } = useHeightMeasure({
    collapsible,
    open,
    transition,
    refs,
    setDisplayHeight,
  });
  useContentObserver(refs.innerRef, shouldRenderChildren, handleMeasuredRef);
  useHeightTargets({ collapsible, open, clearPending, refs, transitionRef, setDisplayHeight, setExiting });

  return {
    displayHeight,
    innerRef: refs.innerRef,
    shouldRenderChildren,
    atRestClosed,
    innerLayoutProps: isWeb ? {} : { onLayout: onInnerLayout },
  };
};

const WebAnimateHeight = forwardRef<TamaguiElement, AnimateHeightProps>(function AnimateHeight(allProps, ref) {
  const { open, children, transition: transitionProp, ...props } = allProps;
  const { knobProps } = useResolvedKnobs();
  // knob transition is undefined under reduced motion / animation="none"
  const transition = transitionProp ?? knobProps.transition;
  const { displayHeight, innerRef, shouldRenderChildren, atRestClosed, innerLayoutProps } = useAnimateHeightState({
    open,
    transition,
  });

  return (
    <View
      ref={ref}
      overflow="hidden"
      {...(displayHeight == null ? {} : { height: displayHeight })}
      {...(atRestClosed ? { display: 'none' as const } : {})}
      {...transitionProps(transition)}
      {...props}>
      {shouldRenderChildren ? (
        <View
          ref={innerRef}
          // keep natural height inside the clipped, height-driven outer
          flexShrink={0}
          {...innerLayoutProps}>
          {children}
        </View>
      ) : null}
    </View>
  );
});

/** Native layout has no height tween, so measurement must not gate visibility. */
const NativeAnimateHeight = forwardRef<TamaguiElement, AnimateHeightProps>(function NativeAnimateHeight(
  { open, children, ...props },
  ref,
) {
  return (
    <View
      ref={ref}
      overflow="hidden"
      {...(open === false ? { display: 'none' as const } : {})}
      {...props}>
      {open === false ? null : <View flexShrink={0}>{children}</View>}
    </View>
  );
});

export const AnimateHeight = forwardRef<TamaguiElement, AnimateHeightProps>(function AnimateHeight(props, ref) {
  return isWeb ? (
    <WebAnimateHeight
      {...props}
      ref={ref}
    />
  ) : (
    <NativeAnimateHeight
      {...props}
      ref={ref}
    />
  );
});
