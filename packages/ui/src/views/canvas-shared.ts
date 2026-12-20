import { MIN_PRESS_TARGET } from '@repo/theme';
import { useCallback, useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import type { ScrollViewRef } from 'tamagui';

type DensityKey = '3' | '5' | 'default';

interface DensityStep {
  height: number;
  rowHeight: number;
}

interface DensityResult<Step> {
  step: Step;
  height: number;
  rowHeight: number;
}

/**
 * Pick the geometry for the size knob (`$3` compact, `$5` roomy, anything else
 * default). Row paint is the press target, so it never drops below 44px.
 */
export const resolveDensity = <Steps extends Record<DensityKey, DensityStep>>(
  steps: Steps,
  sizeToken: string,
  heightProp: number | undefined,
): DensityResult<Steps[DensityKey]> => {
  const key: DensityKey = sizeToken === '3' || sizeToken === '5' ? sizeToken : 'default';
  const step = steps[key];
  return {
    step,
    height: heightProp ?? step.height,
    rowHeight: Math.max(MIN_PRESS_TARGET, step.rowHeight),
  };
};

/** Pinned axis strip that follows the canvas scroll (the follower is not scrollable itself). */
export const usePinnedAxisScroll = () => {
  const axisScrollRef = useRef<ScrollViewRef>(null);
  const handleCanvasScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = event.nativeEvent.contentOffset?.x ?? 0;
    axisScrollRef.current?.scrollTo?.({ x, animated: false });
  }, []);
  return { axisScrollRef, handleCanvasScroll };
};
