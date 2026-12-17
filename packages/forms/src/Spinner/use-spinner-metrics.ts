import { useResolvedKnobs } from '@repo/theme';

import { spinnerSizePx, spinnerSizeToken } from './spinner-size';
import type { SpinnerSize } from './spinner-size';
import { useSpinnerStroke } from './SpinnerGlyph';

/** Knobs, size token, pixel size and resolved stroke color shared by the web and native Spinner. */
export const useSpinnerMetrics = (size: SpinnerSize | undefined, color: string | undefined) => {
  const { knobProps } = useResolvedKnobs();
  const token = spinnerSizeToken(size, knobProps.sizeToken);
  return { knobProps, token, px: spinnerSizePx(token), stroke: useSpinnerStroke(color) };
};
