/**
 * The house keyboard focus ring as Tamagui v3 flat `focus-visible:` clauses.
 *
 * v3 no longer applies `focusVisibleStyle` objects, so the ring that
 * `ensureFocusVisibleRing` resolves is written onto each outline prop as a
 * clause. Numeric lengths carry `px`: a bare number in a flat string reads as
 * a space token.
 */

import { ensureFocusVisibleRing } from '@repo/theme';
import type { ControlStateProps } from '@repo/theme';

interface FocusVisibleRingProps {
  outlineWidth: string;
  outlineStyle: string;
  outlineColor: string;
  outlineOffset: string;
}

const isNumber = (value: unknown): value is number => typeof value === 'number';

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- ring values are raw style values (px number or CSS string)
const clause = (value: unknown) => {
  const css = isNumber(value) ? `${value}px` : String(value);
  return `focus-visible:${css}`;
};

export const focusVisibleRingProps = (override?: ControlStateProps): FocusVisibleRingProps => {
  const ring = ensureFocusVisibleRing(override);
  return {
    outlineWidth: clause(ring.outlineWidth),
    outlineStyle: clause(ring.outlineStyle),
    outlineColor: clause(ring.outlineColor),
    outlineOffset: clause(ring.outlineOffset ?? 0),
  };
};
