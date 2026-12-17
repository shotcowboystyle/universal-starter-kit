/** Class attached to radius-bearing knob fragments at `cornerSmoothing: "smooth"`. */
export const cornerSmoothClassName = 'mp-corner-smooth';

export const CORNER_SMOOTHING_STYLE_TAG_ID = 'mp-corner-smoothing-styles';

/** Live knob stop, published on `<html>` by `CornerSmoothingStyles`. */
export const CORNER_SMOOTHING_ROOT_ATTR = 'data-mp-corner-smoothing';

/** Specified `corner-shape` for the live stop, also on `<html>`. */
export const CORNER_SHAPE_CSS_VAR = '--mp-corner-shape';

/** Specified CSS value for `round` (initial / house default). */
export const CORNER_SHAPE_ROUND = 'round';

/** Specified CSS value for `smooth` — the keyword the AC names. */
export const CORNER_SHAPE_SMOOTH = 'squircle';

/** Chrome 152+ computed form of `round`. */
export const CORNER_SHAPE_ROUND_COMPUTED = 'superellipse(1)';

/** Chrome 152+ computed form of `squircle`. */
export const CORNER_SHAPE_SMOOTH_COMPUTED = 'superellipse(2)';
