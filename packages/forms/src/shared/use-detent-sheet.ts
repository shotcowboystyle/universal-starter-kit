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

export const useDetentSheet = ({
  open,
  onClose,
  maxHeight,
  getDetents,
  parkedAt: parkedAtOption,
}: UseDetentSheetOptions) => {
  const backdropArmedRef = useRef(false);
  const armTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState(0);
  const travel = measuredHeight || maxHeight;
  const detents = useMemo(() => getDetents(travel), [getDetents, travel]);
  const parkedAt = parkedAtOption ?? travel;

  // Start OFF-SCREEN. `0` is "fully expanded", so a 0 default paints the
  // sheet at rest for one frame, then onShow jumps it to `travel` and
  // slides it up — the sheet reads as open → closed → open.
  // oxlint-disable-next-line react/hook-use-state -- lazily created once; the Animated.Value is mutated in place and never replaced
  const [translateY] = useState(() => new Animated.Value(parkedAt));
  // The translate the sheet is settled at. Kept in a ref because the pan
  // callbacks are created once and must not close over a stale value.
  const restRef = useRef(parkedAt);
  const travelRef = useRef(travel);
  const detentsRef = useRef(detents);
  useLayoutEffect(() => {
    travelRef.current = travel;
    detentsRef.current = detents;
  }, [travel, detents]);

  // Async callbacks belong to one committed presentation, never its successor.
  const presentationRef = useRef(0);
  const activeRef = useRef(false);

  /*
   * A sheet at rest below full height is LAID OUT at that height.
   * Translating a full-height frame down pushed its last rows off the screen,
   * or under the keyboard, while the list still measured the full height, so
   * they could never be scrolled into view.
   *
   * `frameCap` rides the same Animated.View as `translateY`, so the swap
   * between "full height, translated" and "detent height, at 0" lands in one
   * commit and the top edge does not move. `restHeightRef` is null at full
   * height; a gesture always runs uncapped, in `travel` coordinates.
   */
  // oxlint-disable-next-line react/hook-use-state -- lazily created once; the Animated.Value is mutated in place and never replaced
  const [frameCap] = useState(() => new Animated.Value(maxHeight));
  const maxHeightRef = useRef(maxHeight);
  const restHeightRef = useRef<number | null>(null);
  // The last uncapped layout, and whether it filled the max height. A capped
  // frame measures only its cap, so when the keyboard moves the max height
  // under a resting sheet, its full height is re-derived from these.
  const naturalRef = useRef(0);
  const filledRef = useRef(false);

  useLayoutEffect(() => {
    maxHeightRef.current = maxHeight;
    const rest = restHeightRef.current;
    frameCap.setValue(rest === null ? maxHeight : Math.min(maxHeight, rest));
    if (rest !== null && naturalRef.current > 0) {
      // oxlint-disable-next-line react-doctor/no-chain-state-updates -- re-derives the measured height when the keyboard moves the max height under a resting sheet
      setMeasuredHeight(filledRef.current ? maxHeight : Math.min(naturalRef.current, maxHeight));
    }
  }, [frameCap, maxHeight]);

  const restAt = useCallback(
    (height: number) => {
      restHeightRef.current = height;
      frameCap.setValue(Math.min(maxHeightRef.current, height));
      restRef.current = 0;
      translateY.setValue(0);
    },
    [frameCap, translateY],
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
  }, [frameCap, translateY]);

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
        if (!finished || toValue === 0) {
          return;
        }
        if (activeRef.current && presentation === presentationRef.current) {
          restAt(height);
        }
      });
    },
    [restAt, translateY],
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
        if (finished && activeRef.current && presentation === presentationRef.current) {
          onClose();
        }
      });
    },
    [onClose, translateY],
  );

  const panResponder = useMemo(
    () =>
      // oxlint-disable-next-line react/refs -- the responder is built once and reads the refs only from its gesture callbacks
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
              restRef.current = value;
            }
          });
          releaseRest();
        },
        onPanResponderMove: (_evt, g) => {
          const next = restRef.current + g.dy;
          // Rubber-band above fully-expanded: an upward drag past the top
          // gives feedback but the sheet cannot leave its own frame.
          translateY.setValue(next < 0 ? next / 3 : next);
        },
        onPanResponderRelease: (_evt, g) => {
          const points = detentsRef.current;
          const tvl = travelRef.current;
          const current = Math.max(0, restRef.current + g.dy);
          // Project where a flick would carry to, the way a scroll view does,
          // so a fast short flick still changes detent.
          const projected = current + g.vy * 120;
          const smallestRest = tvl - Math.min(...points);
          if (projected > smallestRest + dismissThreshold || g.vy > 1.1) {
            dismiss(g.vy);
            return;
          }
          let [best] = points;
          let bestDelta = Number.POSITIVE_INFINITY;
          for (const height of points) {
            const delta = Math.abs(projected - (tvl - height));
            if (delta < bestDelta) {
              bestDelta = delta;
              best = height;
            }
          }
          settleTo(best, g.vy);
        },
        onPanResponderTerminate: () => {
          settleTo(travelRef.current - restRef.current);
        },
      }),
    [dismiss, releaseRest, settleTo, translateY],
  );

  // One entrance per present, whichever trigger gets here first: the effect
  // below (React knows `open` flipped) or Modal.onShow (the platform says the
  // presentation finished). The ref makes the second one a no-op instead of a
  // second slide, and is cleared when the sheet closes.
  const enteredRef = useRef(false);
  const enter = useCallback(() => {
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
      if (activeRef.current && presentation === presentationRef.current) {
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
      if (finished && activeRef.current && presentation === presentationRef.current) {
        translateY.setValue(0);
      }
    });
  }, [translateY]);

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
  }, [open, enter, frameCap, translateY]);

  const handleBackdropPress = useCallback(() => {
    if (backdropArmedRef.current) {
      onClose();
    }
  }, [onClose]);

  const onFrameLayout = (e: LayoutChangeEvent) => {
    // Travel distance for a dismiss, and the basis for the detents. A
    // content-sized sheet is shorter than maxHeight, and sliding it by
    // maxHeight would overshoot into a visible lag.
    if (restHeightRef.current !== null) {
      return;
    }
    const h = Math.round(e.nativeEvent.layout.height);
    if (h <= 0) {
      return;
    }
    naturalRef.current = h;
    filledRef.current = h >= maxHeightRef.current - 1;
    if (h !== measuredHeight) {
      setMeasuredHeight(h);
    }
  };

  return {
    activeRef,
    enter,
    frameCap,
    handleBackdropPress,
    onFrameLayout,
    panHandlers: panResponder.panHandlers,
    translateY,
  };
};
