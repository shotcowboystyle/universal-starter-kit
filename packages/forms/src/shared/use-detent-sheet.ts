/**
 * Drag, detents and entrance for the native bottom sheets (FloatingPanel in
 * forms, SheetModal in ui): one animation state machine (refs, springs,
 * presentation epochs) so both sheets behave identically under a finger.
 *
 * PanResponder, not react-native-gesture-handler: gesture-handler gestures
 * inside a core RN `Modal` need their OWN GestureHandlerRootView within the
 * modal to fire at all.
 *
 * Geometry: `translateY` measures DOWN from fully-expanded, so 0 is the sheet
 * at full height and `travel` is fully off-screen. A detent is a visible
 * height; its resting translate is `travel - height`.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';

// Released more than this far below the smallest detent, the sheet dismisses.
const dismissThreshold = 56;
const enterDuration = 280;
/** Off-screen far beyond any sheet, used until the first measure. */
export const FAR_OFFSCREEN = 10_000;

interface UseDetentSheetOptions {
  open: boolean;
  onClose: () => void;
  /** Tallest the sheet may be (window, keyboard and status bar aware). */
  maxHeight: number;
  /** Visible heights the sheet may rest at for a given travel. Must be referentially stable. */
  getDetents: (travel: number) => number[];
  /** Initial parked translate. Defaults to the first travel (the max height). */
  parkedAt?: number;
}

/** Where a release lands: dismissed, or settled at one of the detent heights. */
type ReleaseOutcome = { kind: 'dismiss' } | { kind: 'settle'; height: number };

interface ReleaseInput {
  points: number[];
  travel: number;
  rest: number;
  dy: number;
  vy: number;
}

/** Project where a flick would carry to, the way a scroll view does, so a fast short flick still changes detent. */
const resolveRelease = ({ points, travel, rest, dy, vy }: ReleaseInput): ReleaseOutcome => {
  const current = Math.max(0, rest + dy);
  const projected = current + vy * 120;
  const smallestRest = travel - Math.min(...points);
  if (projected > smallestRest + dismissThreshold || vy > 1.1) {
    return { kind: 'dismiss' };
  }
  let [best] = points;
  let bestDelta = Number.POSITIVE_INFINITY;
  for (const height of points) {
    const delta = Math.abs(projected - (travel - height));
    if (delta < bestDelta) {
      bestDelta = delta;
      best = height;
    }
  }
  return { kind: 'settle', height: best };
};

/** Mutable sheet state that gesture, animation and lifecycle callbacks share without closing over stale values. */
const useSheetRefs = (parkedAt: number, travel: number, detents: number[], maxHeight: number) => {
  const backdropArmedRef = useRef(false);
  const armTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The translate the sheet is settled at. Kept in a ref because the pan
  // callbacks are created once and must not close over a stale value.
  const restRef = useRef(parkedAt);
  const travelRef = useRef(travel);
  const detentsRef = useRef(detents);
  // Async callbacks belong to one committed presentation, never its successor.
  const presentationRef = useRef(0);
  const activeRef = useRef(false);
  const enteredRef = useRef(false);
  const maxHeightRef = useRef(maxHeight);
  // null at full height; a gesture always runs uncapped, in `travel` coordinates.
  const restHeightRef = useRef<number | null>(null);
  // The last uncapped layout, and whether it filled the max height. A capped
  // frame measures only its cap, so when the keyboard moves the max height
  // under a resting sheet, its full height is re-derived from these.
  const naturalRef = useRef(0);
  const filledRef = useRef(false);
  useLayoutEffect(() => {
    travelRef.current = travel;
    detentsRef.current = detents;
  }, [travel, detents]);
  // One stable bag: its members are all refs, so the identity never changes and
  // callbacks that depend on it (the pan responder above all) are built once.
  return useMemo(
    () => ({
      backdropArmedRef,
      armTimerRef,
      restRef,
      travelRef,
      detentsRef,
      presentationRef,
      activeRef,
      enteredRef,
      maxHeightRef,
      restHeightRef,
      naturalRef,
      filledRef,
    }),
    [],
  );
};

type SheetRefs = ReturnType<typeof useSheetRefs>;

interface SheetValues {
  translateY: Animated.Value;
  frameCap: Animated.Value;
}

/*
 * A sheet at rest below full height is LAID OUT at that height.
 * Translating a full-height frame down pushed its last rows off the screen,
 * or under the keyboard, while the list still measured the full height, so
 * they could never be scrolled into view.
 *
 * `frameCap` rides the same Animated.View as `translateY`, so the swap
 * between "full height, translated" and "detent height, at 0" lands in one
 * commit and the top edge does not move.
 */
const useRestFrame = (
  { translateY, frameCap }: SheetValues,
  refs: SheetRefs,
  maxHeight: number,
  setMeasuredHeight: (height: number) => void,
) => {
  const { maxHeightRef, restHeightRef, naturalRef, filledRef, restRef, travelRef } = refs;

  useLayoutEffect(() => {
    maxHeightRef.current = maxHeight;
    const rest = restHeightRef.current;
    frameCap.setValue(rest === null ? maxHeight : Math.min(maxHeight, rest));
    if (rest !== null && naturalRef.current > 0) {
      setMeasuredHeight(filledRef.current ? maxHeight : Math.min(naturalRef.current, maxHeight));
    }
  }, [frameCap, maxHeight, maxHeightRef, restHeightRef, naturalRef, filledRef, setMeasuredHeight]);

  const restAt = useCallback(
    (height: number) => {
      restHeightRef.current = height;
      frameCap.setValue(Math.min(maxHeightRef.current, height));
      restRef.current = 0;
      translateY.setValue(0);
    },
    [frameCap, translateY, restHeightRef, maxHeightRef, restRef],
  );

  const releaseRest = useCallback(() => {
    const rest = restHeightRef.current;
    if (rest === null) {
      return;
    }
    restHeightRef.current = null;
    const offset = Math.max(0, travelRef.current - Math.min(maxHeightRef.current, rest));
    frameCap.setValue(maxHeightRef.current);
    restRef.current = offset;
    translateY.setValue(offset);
  }, [frameCap, translateY, restHeightRef, travelRef, maxHeightRef, restRef]);

  return { restAt, releaseRest };
};

/** Whether a finished animation still belongs to the presentation that started it. */
const isCurrent = (refs: SheetRefs, presentation: number) =>
  refs.activeRef.current && presentation === refs.presentationRef.current;

const useSheetSprings = (
  translateY: Animated.Value,
  refs: SheetRefs,
  restAt: (height: number) => void,
  onClose: () => void,
) => {
  const { presentationRef, activeRef, restRef, travelRef } = refs;

  const settleTo = useCallback(
    (height: number, velocity = 0) => {
      const presentation = presentationRef.current;
      const toValue = Math.max(0, travelRef.current - height);
      restRef.current = toValue;
      Animated.spring(translateY, {
        toValue,
        velocity,
        damping: 32,
        stiffness: 320,
        mass: 0.9,
        overshootClamping: true,
        // JS driver: see the header. A native-driven node inside this Modal
        // does not advance, and the drag already writes the value from JS.
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (finished && toValue !== 0 && isCurrent(refs, presentation)) {
          restAt(height);
        }
      });
    },
    [restAt, translateY, presentationRef, travelRef, restRef, refs],
  );

  const dismiss = useCallback(
    (velocity = 0) => {
      if (!activeRef.current) {
        return;
      }
      const presentation = presentationRef.current;
      restRef.current = travelRef.current;
      Animated.spring(translateY, {
        toValue: travelRef.current,
        velocity,
        damping: 40,
        stiffness: 400,
        mass: 0.9,
        overshootClamping: true,
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (finished && isCurrent(refs, presentation)) {
          onClose();
        }
      });
    },
    [onClose, translateY, activeRef, presentationRef, travelRef, restRef, refs],
  );

  return { settleTo, dismiss };
};

interface ResponderDeps {
  translateY: Animated.Value;
  refs: SheetRefs;
  releaseRest: () => void;
  dismiss: (velocity?: number) => void;
  settleTo: (height: number, velocity?: number) => void;
}

const usePanResponder = ({ translateY, refs, releaseRest, dismiss, settleTo }: ResponderDeps) =>
  useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_evt, g) => Math.abs(g.dy) > 2,
        // Lifting a rest cap can scroll the list inside, and a scroll lets
        // any ancestor ScrollView the finger started under claim the touch,
        // ending the drag and blurring a focused input on release.
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          translateY.stopAnimation((value) => {
            if (Number.isFinite(value)) {
              refs.restRef.current = value;
            }
          });
          releaseRest();
        },
        onPanResponderMove: (_evt, g) => {
          const next = refs.restRef.current + g.dy;
          // Rubber-band above fully-expanded: an upward drag past the top
          // gives feedback but the sheet cannot leave its own frame.
          translateY.setValue(next < 0 ? next / 3 : next);
        },
        onPanResponderRelease: (_evt, g) => {
          const outcome = resolveRelease({
            points: refs.detentsRef.current,
            travel: refs.travelRef.current,
            rest: refs.restRef.current,
            dy: g.dy,
            vy: g.vy,
          });
          if (outcome.kind === 'dismiss') {
            dismiss(g.vy);
            return;
          }
          settleTo(outcome.height, g.vy);
        },
        onPanResponderTerminate: () => {
          settleTo(refs.travelRef.current - refs.restRef.current);
        },
      }),
    [dismiss, releaseRest, settleTo, translateY, refs],
  );

// One entrance per present, whichever trigger gets here first: the effect
// (React knows `open` flipped) or Modal.onShow (the platform says the
// presentation finished). `enteredRef` makes the second one a no-op instead
// of a second slide, and is cleared when the sheet closes.
const useEntrance = (translateY: Animated.Value, refs: SheetRefs) => {
  const { activeRef, enteredRef, presentationRef, armTimerRef, backdropArmedRef, travelRef, restRef } = refs;
  return useCallback(() => {
    if (!activeRef.current || enteredRef.current) {
      return;
    }
    const presentation = presentationRef.current;
    enteredRef.current = true;
    if (armTimerRef.current !== null) {
      clearTimeout(armTimerRef.current);
    }
    // One frame + small delay so the opening tap cannot dismiss immediately.
    armTimerRef.current = setTimeout(() => {
      if (isCurrent(refs, presentation)) {
        armTimerRef.current = null;
        backdropArmedRef.current = true;
      }
    }, enterDuration);
    // The modal itself fades (so the backdrop dims IN PLACE) and only
    // the sheet slides, on this transform.
    translateY.setValue(travelRef.current);
    restRef.current = 0;
    Animated.timing(translateY, {
      toValue: 0,
      duration: enterDuration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start(({ finished }) => {
      // An interrupted entrance (a drag caught it mid-slide) leaves the pan
      // responder owning the value; only a completed one asserts the rest.
      if (finished && isCurrent(refs, presentation)) {
        translateY.setValue(0);
      }
    });
  }, [translateY, refs, activeRef, enteredRef, presentationRef, armTimerRef, backdropArmedRef, travelRef, restRef]);
};

interface LifecycleInput extends SheetValues {
  open: boolean;
  enter: () => void;
  refs: SheetRefs;
}

const usePresentationLifecycle = ({ open, enter, frameCap, translateY, refs }: LifecycleInput) => {
  const {
    presentationRef,
    activeRef,
    restHeightRef,
    maxHeightRef,
    backdropArmedRef,
    travelRef,
    restRef,
    enteredRef,
    armTimerRef,
  } = refs;
  useEffect(() => {
    presentationRef.current += 1;
    activeRef.current = open;
    restHeightRef.current = null;
    frameCap.setValue(maxHeightRef.current);
    if (open) {
      enter();
    } else {
      backdropArmedRef.current = false;
      const parked = travelRef.current || FAR_OFFSCREEN;
      translateY.setValue(parked);
      restRef.current = parked;
    }
    return () => {
      // Invalidate first: stopping an animation can synchronously finish it.
      activeRef.current = false;
      presentationRef.current += 1;
      enteredRef.current = false;
      if (armTimerRef.current !== null) {
        clearTimeout(armTimerRef.current);
        armTimerRef.current = null;
      }
      translateY.stopAnimation();
    };
  }, [
    open,
    enter,
    frameCap,
    translateY,
    presentationRef,
    activeRef,
    restHeightRef,
    maxHeightRef,
    backdropArmedRef,
    travelRef,
    restRef,
    enteredRef,
    armTimerRef,
  ]);
};

/**
 * Travel distance for a dismiss, and the basis for the detents. A
 * content-sized sheet is shorter than maxHeight, and sliding it by
 * maxHeight would overshoot into a visible lag.
 */
const createFrameLayoutHandler =
  (refs: SheetRefs, measuredHeight: number, setMeasuredHeight: (height: number) => void) => (e: LayoutChangeEvent) => {
    if (refs.restHeightRef.current !== null) {
      return;
    }
    const h = Math.round(e.nativeEvent.layout.height);
    if (h <= 0) {
      return;
    }
    refs.naturalRef.current = h;
    refs.filledRef.current = h >= refs.maxHeightRef.current - 1;
    if (h !== measuredHeight) {
      setMeasuredHeight(h);
    }
  };

export const useDetentSheet = ({
  open,
  onClose,
  maxHeight,
  getDetents,
  parkedAt: parkedAtOption,
}: UseDetentSheetOptions) => {
  const [measuredHeight, setMeasuredHeight] = useState(0);
  const travel = measuredHeight || maxHeight;
  const detents = useMemo(() => getDetents(travel), [getDetents, travel]);
  const parkedAt = parkedAtOption ?? travel;

  // Start OFF-SCREEN. `0` is "fully expanded", so a 0 default paints the
  // sheet at rest for one frame, then onShow jumps it to `travel` and
  // slides it up — the sheet reads as open → closed → open.
  // oxlint-disable-next-line react/hook-use-state -- lazily created once; the Animated.Value is mutated in place and never replaced
  const [translateY] = useState(() => new Animated.Value(parkedAt));
  // oxlint-disable-next-line react/hook-use-state -- lazily created once; the Animated.Value is mutated in place and never replaced
  const [frameCap] = useState(() => new Animated.Value(maxHeight));
  const refs = useSheetRefs(parkedAt, travel, detents, maxHeight);

  const { restAt, releaseRest } = useRestFrame({ translateY, frameCap }, refs, maxHeight, setMeasuredHeight);
  const { settleTo, dismiss } = useSheetSprings(translateY, refs, restAt, onClose);
  const panResponder = usePanResponder({ translateY, refs, releaseRest, dismiss, settleTo });
  const enter = useEntrance(translateY, refs);
  usePresentationLifecycle({ open, enter, frameCap, translateY, refs });

  const handleBackdropPress = useCallback(() => {
    if (refs.backdropArmedRef.current) {
      onClose();
    }
  }, [onClose, refs]);

  return {
    activeRef: refs.activeRef,
    enter,
    frameCap,
    handleBackdropPress,
    onFrameLayout: createFrameLayoutHandler(refs, measuredHeight, setMeasuredHeight),
    panHandlers: panResponder.panHandlers,
    translateY,
  };
};
