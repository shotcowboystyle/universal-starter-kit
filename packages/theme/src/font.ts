import type { GenericFont } from '@tamagui/web';
import { createFont } from '@tamagui/web';

import {
  bodyFontLineHeights,
  bodyFontSizes,
  bodyLineHeightPx,
  categoryLineHeights,
  pxLengths,
} from './theme/defaults/fonts';
import { isNumber } from './type-guards';

const defaults = {
  // The era's `body` ladder. Its `4` step is what `size={true}` reads (v3
  // dropped the `true` font key). A DIFFERENT ladder is the defect this
  // guards against —
  // a family knob that also resizes the label is still moving type off the
  // ramp. A consumer font registered through this helper lands exactly where
  // the built-in category fonts do.
  size: bodyFontSizes,
  // Floored at the generic body ratio. `createDefaultFont` does not
  // know which category it is building, so it takes the sans-serif floor;
  // `defaults/fonts.ts` applies the per-category ones.
  // px strings: v3 reads a bare number here as a ratio of the font size.
  lineHeight: pxLengths(categoryLineHeights('sans-serif')),
  // Neutral by default: tracking is a per-family function of size,
  // so a shared constant table is always wrong for someone — the previous
  // Inter-ish table leaked +3px tracking into mono/script faces at $5/$6.
  // Explicit zeros, not
  // an empty table: an empty table emits no `--f-letterSpacing-*` and the
  // value falls through to the `:root` Inter curve.
  letterSpacing: Object.fromEntries(Object.keys(bodyFontSizes).map((k): [string, number] => [k, 0])),
  // The era's body weight. Was 300, which is off the reference's 400 label
  // weight in the light direction and made a bodyFont flip change weight.
  weight: {
    4: '400',
  } as const,
};

export const createDefaultFont = <A extends GenericFont>(font: Partial<A> & { family: A['family'] }): A => {
  const size = font.size ?? defaults.size;
  const lineHeight =
    size === defaults.size
      ? defaults.lineHeight
      : Object.fromEntries(
          Object.entries(size).map(([k, v]) => [
            k,
            isNumber(v) ? `${bodyFontLineHeights[k] ?? bodyLineHeightPx(v)}px` : v,
          ]),
        );
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- SAFETY: createFont returns the GenericFont it is given, and font supplies the caller's A-specific keys over the defaults
  return createFont({
    lineHeight,
    letterSpacing: defaults.letterSpacing,
    weight: defaults.weight,
    ...font,
    size,
  } as unknown as A);
};
