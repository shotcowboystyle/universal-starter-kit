/**
 * Geometry, dismiss radius and dismiss handlers shared by the forms Chip and
 * the ui Chip (ui imports them through `@repo/forms`). Chip geometry rides the
 * GENERATED `controlCompact` recipe family; the pill hugs its label, so the
 * vertical inset derives as a quarter of the recipe padX.
 */

import { radiusStopFromToken, resolveRadiusClass, sizeRecipeForToken } from '@repo/theme';
import type { KeyboardEvent } from 'react';
import { styled } from 'tamagui';

export const CHIP_RECIPE_FAMILY = 'controlCompact' as const;
export const CHIP_SIZE_TOKENS = ['2', '3', '4', '5'] as const;

export const chipFrameGeometry = (token: string) => {
  const recipe = sizeRecipeForToken(token, { family: CHIP_RECIPE_FAMILY });
  return {
    paddingHorizontal: recipe.paddingHorizontal,
    paddingVertical: Math.round(recipe.paddingHorizontal * 0.25),
    gap: recipe.gap,
  };
};

export const chipFrameVariants = Object.fromEntries(CHIP_SIZE_TOKENS.map((token) => [token, chipFrameGeometry(token)]));

export const chipTextVariants = Object.fromEntries(
  CHIP_SIZE_TOKENS.map((token) => [
    token,
    { fontSize: sizeRecipeForToken(token, { family: CHIP_RECIPE_FAMILY }).fontSize },
  ]),
);

type ChipSizeInput = string | number | boolean | null | undefined;

/** A size value as its recipe token; `true` is the `'true'` (= `'4'`) row, as v2's spread passed it. */
const chipToken = (val: ChipSizeInput): string => String(val ?? '3');

/** `size` variants for ChipFrame / ChipText: every token resolves through the generated recipe. */
export const chipFrameSizeVariants = styled.dynamic<ChipSizeInput>((val) => chipFrameGeometry(chipToken(val)));

export const chipTextSizeVariants = styled.dynamic<ChipSizeInput>((val) => ({
  fontSize: sizeRecipeForToken(chipToken(val), { family: CHIP_RECIPE_FAMILY }).fontSize,
}));

/** CIRCULAR-AT-FULL. At full, 1000 paints the same h/2 circle and stays a token the constraint audit reads as a pill. */
export const resolveDismissRadius = (radius: string | number): string | number => {
  const stop = radiusStopFromToken(radius);
  if (stop === 'full') {
    return 1000;
  }
  return stop ? resolveRadiusClass('CIRCULAR-AT-FULL', stop) : radius;
};

// The DOM hands the key handler its event, but tamagui types `onKeyDown` as `() => void`.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion, anti-slop/no-chained-type-assertions -- SAFETY: the DOM always invokes onKeyDown with a KeyboardEvent; only tamagui's prop type omits the parameter
export const asKeyDownProp = (handler: (e: KeyboardEvent) => void): (() => void) => handler as unknown as () => void;

/** Press + Enter/Space handlers for the dismiss end-cap; both stop propagation so the pill itself is not pressed. */
export const chipDismissHandlers = (onDismiss: () => void) => ({
  onPress: (e: { stopPropagation?: () => void }) => {
    e.stopPropagation?.();
    onDismiss();
  },
  onKeyDown: asKeyDownProp((e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      onDismiss();
    }
  }),
});
