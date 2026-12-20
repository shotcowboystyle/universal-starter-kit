import { getTokens, getVariableValue, isAndroid, styled } from '@tamagui/web';

import { isNumber } from '../type-guards';

/**
 * Tamagui v3 dropped the `elevation` style prop and `@tamagui/stacks`'
 * `getElevation`. This is the same size-token → shadow mapping v2 used, so
 * `elevation="4"` keeps painting the shadow it did before the upgrade.
 */
export type ElevationInput = string | number | boolean | null | undefined;

export interface ElevationShadowProps {
  shadowColor?: string;
  shadowRadius?: number;
  shadowOffset?: { width: number; height: number };
  elevationAndroid?: number;
}

// v2 fell back to 10 when the `$true` size token was not a number.
const DEFAULT_ELEVATION_PX = 10;
const DEFAULT_SIZE_TOKEN = '4';
/** Inputs that paint no shadow at all. */
const NO_ELEVATION = new Set<ElevationInput>([false, '', 0, '0']);

const elevationPx = (value: Exclude<ElevationInput, null | undefined>): number => {
  if (isNumber(value)) {
    return value;
  }
  const key = value === true ? DEFAULT_SIZE_TOKEN : String(value);
  const resolved: unknown = getVariableValue(getTokens().size[key]);
  if (isNumber(resolved)) {
    return resolved;
  }
  const numeric = Number(key);
  return Number.isFinite(numeric) ? numeric : DEFAULT_ELEVATION_PX;
};

/** Shadow props for an elevation token / px; empty for none, 0 or false. */
export const elevationShadow = (value: ElevationInput): ElevationShadowProps => {
  if (value == null || NO_ELEVATION.has(value)) {
    return {};
  }
  const px = elevationPx(value);
  if (px === 0) {
    return {};
  }
  const height = Math.round(px / 4 + 1);
  const shadow: ElevationShadowProps = {
    shadowColor: 'shadowColor',
    shadowRadius: Math.round(px / 2 + 2),
    shadowOffset: { width: 0, height },
  };
  if (isAndroid) {
    shadow.elevationAndroid = 2 * height;
  }
  return shadow;
};

/** `variants: { elevation: elevationVariant }` restores the v2 prop on a styled frame. */
export const elevationVariant = styled.dynamic<ElevationInput>((value) => elevationShadow(value));
