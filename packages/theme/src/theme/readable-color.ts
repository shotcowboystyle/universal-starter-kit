import { useMemo } from 'react';
import { useTheme as useTamaguiTheme } from 'tamagui';

import {
  aaTextContrastRatio,
  contrastRatio,
  holdInkFloor,
  normalizeToHex,
  pickReadableForeground,
  relativeLuminance,
} from './color-rules';

/**
 * Luminance-computed readable text/glyph colors (Axiom 15 OPTICS + Axiom 12
 * LEGIBLE FLOOR).
 *
 * Two catalog-wide contrast traps this module closes:
 *
 * 1. Text sitting ON an accent/solid FILL (`useReadableTextOn`). Components
 *    that paint a selected/active row, chip or avatar with `$accentBackground`
 *    (or any solid step) and then let the label inherit the scheme's `$color`
 *    render ink-on-accent (~2.6:1) or, worse, near-white-on-bright-tint
 *    (~1.2:1). The readable foreground is whichever scheme anchor
 *    (paper `$color1` / ink `$color12`) carries more contrast on the ACTUAL
 *    fill — never assumed.
 *
 * 2. Accent-hued text on the PAGE (`useAccentOnSurface`). The readable accent
 *    is the most chromatic step of the theme's own accent ramp that still
 *    clears AA (4.5:1) on both page surfaces — a mid accent in light, a pale
 *    accent in dark.
 *
 * Both read live theme values so they stay correct across schemes, tints and
 * custom accent palettes; they mirror the runtime pattern already used by the
 * Switch thumb, Toast and Calendar chip.
 */

type ThemeValues = Record<string, { val?: unknown } | undefined>;

const useThemeValues = (): ThemeValues => useTamaguiTheme();

const isFilled = (value: string | undefined): value is string => value !== undefined && value !== '';

/** The hex form of a color value, or `null` when it is absent or cannot be parsed. */
const hexOf = (value: string | undefined): string | null => (isFilled(value) ? normalizeToHex(value) : null);

const isParseable = (value: string | undefined): value is string => hexOf(value) !== null;

const resolveTokenValue = (theme: ThemeValues, token: string): string | undefined => {
  const key = token.startsWith('$') ? token.slice(1) : token;
  const val = theme[key]?.val;
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- theme `val` is untyped (Tamagui Variable); this is the boundary that narrows it to a string
  return typeof val === 'string' ? val : undefined;
};

// v3 tokens are bare theme keys (`color11`), so a value is a token when the theme has it.
const resolveTokenOrLiteral = (theme: ThemeValues, value: string | undefined): string | undefined =>
  value === undefined ? undefined : (resolveTokenValue(theme, value) ?? value);

const splitKey = (key: string): (string | undefined)[] =>
  key.split('|').map((part) => (part === '' ? undefined : part));

const resolveRamp = (theme: ThemeValues, count: number): (string | undefined)[] =>
  Array.from({ length: count }, (_, index) => resolveTokenValue(theme, `accent${index + 1}`));

const readableTextOn = (fill?: string, paper?: string, ink?: string): string | undefined => {
  const colors = [fill, paper, ink];
  if (!colors.every(isParseable)) {
    return undefined;
  }
  const [parsedFill, parsedPaper, parsedInk] = colors;
  return holdInkFloor(parsedFill, pickReadableForeground(parsedFill, parsedPaper, parsedInk));
};

/**
 * Readable text/glyph color to sit ON `fill` (a token like "accentBackground"
 * / "color8", or an already-resolved color value — e.g. the step returned by
 * `useAccentTintedSurface`): the scheme's paper (`$color1`) or ink (`$color12`)
 * anchor, whichever contrasts more on the resolved fill, returned as a concrete
 * value so no nested sub-theme can flip it. When neither anchor clears AA on
 * the fill, the pole that does (`holdInkFloor`). Returns `undefined` when any
 * color fails to resolve/parse — callers keep their own default in that case.
 */
export const useReadableTextOn = (fillInput: string | undefined): string | undefined => {
  const theme = useThemeValues();
  const fill = resolveTokenOrLiteral(theme, fillInput);
  const paper = resolveTokenValue(theme, 'color1');
  const ink = resolveTokenValue(theme, 'color12');
  return useMemo(() => readableTextOn(fill, paper, ink), [fill, paper, ink]);
};

/**
 * Pure resolver behind {@link useLegibleInkOn}: `preferred` when it clears AA
 * on `fill`, otherwise the readable anchor (paper or ink) held to the floor
 * by `holdInkFloor`. Any unparseable input returns `preferred`.
 */
export const resolveLegibleInkOn = ({
  fill,
  preferred,
  paper,
  ink,
}: {
  fill?: string;
  preferred?: string;
  paper?: string;
  ink?: string;
}): string | undefined => {
  const fillHex = isFilled(fill) ? normalizeToHex(fill) : null;
  const preferredHex = isFilled(preferred) ? normalizeToHex(preferred) : null;
  if (!isFilled(fill) || fillHex === null || !isFilled(preferred) || preferredHex === null) {
    return preferred;
  }
  const fillLum = relativeLuminance(fillHex);
  if (contrastRatio(relativeLuminance(preferredHex), fillLum) >= aaTextContrastRatio) {
    return preferred;
  }
  const hasReadableAnchors =
    isFilled(paper) && isFilled(ink) && normalizeToHex(paper) !== null && normalizeToHex(ink) !== null;
  const anchor = hasReadableAnchors ? pickReadableForeground(fill, paper, ink) : preferred;
  return holdInkFloor(fill, anchor);
};

/**
 * Keep a component's own ink (`preferred`, e.g. a chip's `$blue12` or a
 * muted `$color11` title) on `fill` while it clears AA, and hand over to the
 * readable anchor, then a pole, where it does not. The token comes back
 * untouched when it passes, so a scheme where the pair already reads keeps
 * its exact paint; a replacement comes back as a concrete color.
 */
export const useLegibleInkOn = (fillInput: string | undefined, preferred: string): string => {
  const theme = useThemeValues();
  const fill = resolveTokenOrLiteral(theme, fillInput);
  const preferredValue = resolveTokenOrLiteral(theme, preferred) ?? preferred;
  const paper = resolveTokenValue(theme, 'color1');
  const ink = resolveTokenValue(theme, 'color12');
  return useMemo(() => {
    const resolved = resolveLegibleInkOn({ fill, preferred: preferredValue, paper, ink });
    return !isFilled(resolved) || resolved === preferredValue ? preferred : resolved;
  }, [fill, preferred, preferredValue, paper, ink]);
};

/** Lowest of the step's contrasts against both page surfaces; 0 when the step cannot be parsed. */
const surfaceContrast = (step: string | undefined, l1: number, l2: number): number => {
  const hex = hexOf(step);
  if (hex === null) {
    return 0;
  }
  const stepLum = relativeLuminance(hex);
  return Math.min(contrastRatio(stepLum, l1), contrastRatio(stepLum, l2));
};

/** Most chromatic passing step = the lowest contrast that still clears AA (accent steps get paler as contrast climbs). */
const mostChromaticPassingStep = (steps: (string | undefined)[], l1: number, l2: number): string | undefined =>
  steps
    .flatMap((step) => {
      const min = surfaceContrast(step, l1, l2);
      return isFilled(step) && min >= aaTextContrastRatio ? [{ step, min }] : [];
    })
    .toSorted((a, b) => a.min - b.min)[0]?.step;

const accentOnSurface = (c1: string | undefined, c2: string | undefined, ink: string, stepsKey: string): string => {
  const bg1 = hexOf(c1);
  const bg2 = hexOf(c2);
  if (bg1 === null || bg2 === null) {
    return ink;
  }
  return mostChromaticPassingStep(splitKey(stepsKey), relativeLuminance(bg1), relativeLuminance(bg2)) ?? ink;
};

/**
 * Accent-hued text/link color readable on the page surfaces (color1/color2).
 * Scans the theme's own accent ramp for the most chromatic step that clears
 * the AA text floor against BOTH page surfaces; falls back to readable neutral
 * ink (`$color12`) when no accent step qualifies or the ramp is absent (e.g.
 * tint sub-themes, where neutral text is the house default anyway).
 */
export const useAccentOnSurface = (): string => {
  const theme = useThemeValues();
  const c1 = resolveTokenValue(theme, 'color1');
  const c2 = resolveTokenValue(theme, 'color2');
  const ink = resolveTokenValue(theme, 'color12') ?? 'color12';
  const stepsKey = resolveRamp(theme, 12).join('|');
  return useMemo(() => accentOnSurface(c1, c2, ink, stepsKey), [c1, c2, ink, stepsKey]);
};

/**
 * Accent SURFACE tier of the accent ramp, mirrored by scheme — the fill for a
 * selected/current chip that must carry the accent language at SURFACE
 * strength rather than as a solid (selection is accent; the ViewSwitcher
 * rider pins segmented-control strength at "tinted", not the solid an accent
 * CTA takes).
 *
 * The step is a declared ramp POSITION, the same way the neutral ramp declares
 * its tiers (surface `$color2`, UI background `$color3`-`$color5`, text
 * `$color11`-`$color12`): the accent ramp's surface end is its palest step in a
 * light scheme and its deepest in a dark one, so the chip reads as a tinted
 * surface on either page. Scheme polarity comes from the paper/ink ANCHORS,
 * never from a surface token — a tint re-ramps surfaces, and keying off one
 * made this pick drift a step per tint (measured: the chip slid from the pale
 * accent to the palest accent under a yellow tint).
 *
 * Returns `undefined` when the accent ramp is absent or unparseable (tint
 * sub-themes without an accent ramp) — callers keep their neutral default
 * rather than render an unthemed chip.
 */
// Ramp positions (1-based) of the accent surface tier per scheme.
const ACCENT_SURFACE_STEP_LIGHT = 11;
const ACCENT_SURFACE_STEP_DARK = 1;

export interface ResolveAccentTintedSurfaceInput {
  /** Accent ramp steps 1..12, as raw color values; holes allowed. */
  steps: (string | undefined)[];
  /** Scheme paper anchor (`$color1`). */
  paper?: string;
  /** Scheme ink anchor (`$color12`). */
  ink?: string;
}

/** Pure resolver behind {@link useAccentTintedSurface} — see its docs. */
export const resolveAccentTintedSurface = ({
  steps,
  paper,
  ink,
}: ResolveAccentTintedSurfaceInput): string | undefined => {
  const paperHex = isFilled(paper) ? normalizeToHex(paper) : null;
  const inkHex = isFilled(ink) ? normalizeToHex(ink) : null;
  if (paperHex === null || inkHex === null) {
    return undefined;
  }
  const isLight = relativeLuminance(paperHex) > relativeLuminance(inkHex);
  const step = steps[(isLight ? ACCENT_SURFACE_STEP_LIGHT : ACCENT_SURFACE_STEP_DARK) - 1];
  if (!isFilled(step) || normalizeToHex(step) === null) {
    return undefined;
  }
  return step;
};

export const useAccentTintedSurface = (): string | undefined => {
  const theme = useThemeValues();
  const paper = resolveTokenValue(theme, 'color1');
  const ink = resolveTokenValue(theme, 'color12');
  const stepsKey = resolveRamp(theme, 12).join('|');
  return useMemo(() => resolveAccentTintedSurface({ steps: splitKey(stepsKey), paper, ink }), [paper, ink, stepsKey]);
};

/**
 * A named solid in the accent ramp. `token` is what a caller paints
 * (`$accentBackground`, `$accent9`); `value` is the resolved color.
 */
export interface AaSolidCandidate {
  token: string;
  value: string | undefined;
}

export interface ResolveAaSolidFillInput {
  /** The selected solid, usually `$accentBackground`. */
  preferred: AaSolidCandidate;
  /**
   * Accent solids (steps 1–10). Pale anchors 11–12 are tinted surfaces, not
   * selection solids — they would pass AA as chips and fail as selection marks.
   */
  solids: AaSolidCandidate[];
  paper?: string;
  ink?: string;
  /** Defaults to {@link aaTextContrastRatio} (4.5). */
  floor?: number;
}

const bestAnchorContrast = (fill: string, paperLum: number, inkLum: number): number => {
  const hex = normalizeToHex(fill);
  if (hex === null) {
    return 0;
  }
  const fillLum = relativeLuminance(hex);
  return Math.max(contrastRatio(fillLum, paperLum), contrastRatio(fillLum, inkLum));
};

interface AnchorLuminances {
  paper: number;
  ink: number;
}

const anchorLuminances = (paper: string | undefined, ink: string | undefined): AnchorLuminances | undefined => {
  const paperHex = hexOf(paper);
  const inkHex = hexOf(ink);
  return paperHex === null || inkHex === null
    ? undefined
    : { paper: relativeLuminance(paperHex), ink: relativeLuminance(inkHex) };
};

const clearsFloor = (value: string | undefined, anchors: AnchorLuminances, floor: number): value is string =>
  isFilled(value) && bestAnchorContrast(value, anchors.paper, anchors.ink) >= floor;

/** The solid whose luminance is closest to the preferred fill (ties keep the first) among those clearing the floor. */
const nearestPassingSolid = (
  solids: ResolveAaSolidFillInput['solids'],
  anchors: AnchorLuminances,
  floor: number,
  preferredLum: number | undefined,
): string | undefined =>
  solids
    .flatMap(({ token, value }) => {
      const hex = clearsFloor(value, anchors, floor) ? normalizeToHex(value) : null;
      if (hex === null) {
        return [];
      }
      return [{ token, dist: preferredLum === undefined ? 0 : Math.abs(relativeLuminance(hex) - preferredLum) }];
    })
    .toSorted((a, b) => a.dist - b.dist)[0]?.token;

/**
 * Pick an accent solid that can carry AA text (paper or ink ≥ 4.5).
 *
 * A mid-chroma solid can clear the graphic 3:1 tier and still miss the text
 * floor with both scheme anchors (the stock dark `#7766cc` measured 4.02:1
 * before the build held `$accentBackground` to it). Walking to the
 * nearest passing solid keeps the mark on the accent channel instead
 * of dropping to ink or a tinted surface.
 *
 * Returns the preferred token when it already clears the floor, otherwise
 * the solid token whose resolved luminance is closest to the preferred fill.
 */
export const resolveAaSolidFill = ({
  preferred,
  solids,
  paper,
  ink,
  floor = aaTextContrastRatio,
}: ResolveAaSolidFillInput): string => {
  const anchors = anchorLuminances(paper, ink);
  if (anchors === undefined) {
    return preferred.token;
  }
  if (clearsFloor(preferred.value, anchors, floor)) {
    return preferred.token;
  }
  const preferredHex = hexOf(preferred.value);
  const preferredLum = preferredHex === null ? undefined : relativeLuminance(preferredHex);
  return nearestPassingSolid(solids, anchors, floor, preferredLum) ?? preferred.token;
};

/**
 * Token to paint as a selected/current solid so on-fill text clears AA.
 * See {@link resolveAaSolidFill}.
 */
export const useAaSolidFill = (preferredToken: string): string => {
  const theme = useThemeValues();
  const paper = resolveTokenValue(theme, 'color1');
  const ink = resolveTokenValue(theme, 'color12');
  const preferredValue = resolveTokenOrLiteral(theme, preferredToken) ?? preferredToken;
  const solidsKey = resolveRamp(theme, 10).join('|');
  return useMemo(
    () =>
      resolveAaSolidFill({
        preferred: { token: preferredToken, value: preferredValue },
        solids: splitKey(solidsKey).map((value, index) => ({ token: `$accent${index + 1}`, value })),
        paper,
        ink,
      }),
    [preferredToken, preferredValue, paper, ink, solidsKey],
  );
};
