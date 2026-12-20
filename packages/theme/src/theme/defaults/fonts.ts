import { defaultConfig } from '@tamagui/config/v5';
import { createInterFont } from '@tamagui/font-inter';
// `@tamagui/web`, not `tamagui`: createDefaultThemeConfig.test.ts mocks the
// whole `tamagui` module down to `createTamagui`, and this module is on that
// spec's import graph.
import { createFont } from '@tamagui/web';
import type { GenericFont } from '@tamagui/web';

import { flooredLineHeight, fontCategoryMetrics } from '../font-category-metrics';
import { fontCategoryStacks } from '../font-category-stacks';
import type { FontCategory } from '../knobs';

// Default purpose fonts for components that reference $heading / $body
// directly, both backed by Inter.
//
// These tables used to be @tamagui/config/v4's — headings on a
// 1.4x scale (H1 $10 = 64px) at whatever weight the knob happened to default
// to, body at 14px with `lineHeight = size + 10`. Against the v5 era this
// package now pins (see `TAMAGUI_ERA` in createDefaultThemeConfig.ts) that is a
// different typographic voice, not a variation on one: H1 was 64px/400 where
// stock v5 is 40px/800, large and light against compact and heavy. And
// `size + 10` is not a ratio at all — 1.91 at 11px, 1.22 at 46px — which is
// why v5 replaced it with an explicit taper.
//
// So the tables are no longer transcribed. They are READ from
// `defaultConfig.fonts`, which means the era pin is load-bearing rather than
// decorative: re-point it and the type scale follows, and there is no local
// copy that can drift from upstream between pins. That also retires the
// hand-mirrored `interBaseSizes` table this file used to carry purely so
// tracking could be computed per key — the size table it needed IS the one
// upstream ships.
//
// Tracking-by-size (Axiom 15 OPTICS): letter-spacing is a function
// of the rendered size, not a constant — slightly loose at caption sizes,
// increasingly tight at display sizes (the same optical behavior Apple's SF
// implements per point size). The curve is Inter's own dynamic-metrics
// model (rsms.me/inter/dynmetrics): tracking(em) = a + b·e^(c·size).
//
// ── Category fonts (re-derived against the era pin) ──────────────
//
// A bodyFont stop is a FAMILY choice. It must move the family and nothing
// else, so every category font is built from the era's own `$body` tables
// rather than a ramp of its own. Measured on the label text node before this
// change, both schemes:
//
//   sans-serif   Inter          15px/23px
//   serif        Georgia        14px/24px
//   mono         ui-monospace   14px/24px
//   rounded      Nunito         14px/24px
//
// Registering the families (the first half of the fix) stopped the collapse to
// -apple-system 14px/normal, but the era pin landed after it and moved `$body`
// to 15/23 — so ten of eleven stops were left on a second ladder, and flipping
// the knob resized the label by a pixel and moved its leading. Same defect
// class as the original one: the knob was still taking type off
// the ramp, just more quietly.
//
// Three deliberate departures from `$body`, all upward and all for legibility:
//
//  1. Leading is floored per category — `flooredLineHeight` raises the era's
//     value where the taper falls under the category's ratio, never lowers
//     it. Only display steps move; every text step is `$body`'s own value.
//  2. Tracking is 0, not Inter's curve. That curve is Inter-specific, and an
//     empty table is not neutral: the class Tamagui emits for `$mono` does
//     not declare `--f-letterSpacing-*`, so the value fell through to the
//     `:root` Inter one and Georgia and Nunito rendered at Inter's −0.13px.
//     There is no measured optical curve for these faces, so 0 is the honest
//     value rather than a borrowed one.
//  3. Weight is the era's (400 at every step). The previous default was 300,
//     which is off the reference's label weight in the other direction.
//
// `$body` itself is untouched: it IS upstream's table under the pin. Its
// ratio dips below the 1.4 body leading floor from $11 up; FontKnobStyles
// floors that scope on web, and correcting the table would have to be argued
// on its own, not smuggled in here.

const TRACKING_A = -0.0223;
const TRACKING_B = 0.185;
const TRACKING_C = -0.1745;

/** Inter dynamic tracking for a rendered `sizePx`, in em. */
export const interTrackingEm = (sizePx: number): number => TRACKING_A + TRACKING_B * Math.exp(TRACKING_C * sizePx);

/** Inter dynamic tracking for a rendered `sizePx`, in px (2-decimal). */
export const interTrackingPx = (sizePx: number): number => Math.round(interTrackingEm(sizePx) * sizePx * 100) / 100;

/**
 * Legacy `size + 10` leading. Kept for `createDefaultFont` callers that pass
 * their own size table and therefore have no era leading to floor.
 */
export const BODY_LINE_HEIGHT_OFFSET = 10;

export const bodyLineHeightPx = (sizePx: number): number => sizePx + BODY_LINE_HEIGHT_OFFSET;

/**
 * A tamagui font table with Variables unwrapped and `$` prefixes stripped.
 * Upstream hands these back either raw or wrapped depending on where in the
 * config pipeline they were read, and `createInterFont` wants them raw.
 */
type RawFontTable<T> = Record<string, T | { val?: T }>;

const plain = <T extends number | string>(raw: RawFontTable<T> | undefined) =>
  Object.fromEntries(
    Object.entries(raw ?? {}).flatMap(([key, value]) => {
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Tamagui font tables hold bare values or `{ val }` Variables depending on pipeline stage
      const unwrapped = typeof value === 'object' && value !== null ? value.val : value;
      return unwrapped === undefined ? [] : [[key.replace(/^\$/u, ''), unwrapped] as const];
    }),
  );

/**
 * A tamagui font table's lengths as px numbers, with Variables and `$`
 * prefixes unwrapped. The v3 era ships them as px strings ("15px"); the
 * tracking and leading math here needs the number.
 */
const numbers = (raw: RawFontTable<number | string> | undefined): Record<string, number> =>
  Object.fromEntries(
    // oxlint-disable-next-line unicorn/prefer-number-coercion -- parseFloat on purpose: Number("23px") is NaN
    Object.entries(plain<number | string>(raw)).map(([key, value]) => [key, Number.parseFloat(String(value))]),
  );

/**
 * px numbers back to px strings for a font's `lineHeight`. Tamagui v3 reads a
 * bare number there as a RATIO of the font size (native), so leading must be
 * written as a length to stay the length it is.
 */
export const pxLengths = (table: Record<string, number>): Record<string, `${number}px`> =>
  Object.fromEntries(Object.entries(table).map(([key, px]) => [key, `${px}px` as const]));

/** Inter dynamic tracking for every key of a size table. */
const trackingFor = (sizes: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(sizes).map(([key, px]) => [key, interTrackingPx(px)]));

/** Zero tracking for every key of a size table (non-Inter faces). */
const neutralTracking = (sizes: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.keys(sizes).map((key) => [key, 0]));

const v5Body = defaultConfig.fonts.body;
const v5Heading = defaultConfig.fonts.heading;
const bodySizes = numbers(v5Body.size);
const bodyLineHeights = numbers(v5Body.lineHeight);
const bodyWeights = plain<string>(v5Body.weight);
const headingSizes = numbers(v5Heading.size);

/**
 * The era's body size table. Exported under its historical name because
 * `createDefaultFont` defaults to it, so a consumer-registered category font
 * lands on the same ladder as the built-in ones instead of a private copy
 * that drifts at the next pin.
 */
export const bodyFontSizes: Record<string, number> = bodySizes;

/** The era's body leading, before any per-category floor. */
export const bodyFontLineHeights: Record<string, number> = bodyLineHeights;

/**
 * Inter faces the workspace ships. v5 heading weights are sparse — 600 up to
 * $5, 700 at $6–$8, 800 from $9 — and A4's reading of that is the point:
 * everything between inherits, so bold is rare and therefore means something.
 * Each declared weight needs a face or the browser synthesizes one.
 */
const interFaces = {
  400: { normal: 'Inter' },
  600: { normal: 'InterSemiBold' },
  700: { normal: 'InterBold' },
  800: { normal: 'InterExtraBold' },
} as const;

/**
 * Concrete family stacks for each `headingFont`/`bodyFont` category. Alias of
 * the one table in `font-category-stacks.ts`, which `FontKnobStyles` also reads
 * for its `--f-family` fallback — one stop cannot render two faces.
 */
export const fontFamilyStacks = fontCategoryStacks;

export type FontFamilyCategory = FontCategory;

/**
 * Leading for one category: the era's body table with the category's leading
 * floor applied. Every text step comes back as `$body`'s own value; only the
 * display steps, where the era's taper eases below the floor, move up.
 */
export const categoryLineHeights = (category: FontCategory): Record<string, number> => {
  const minRatio = (fontCategoryMetrics[category] ?? fontCategoryMetrics['sans-serif']).body;
  return Object.fromEntries(
    Object.entries(bodySizes).map(([key, px]) => [
      key,
      flooredLineHeight(px, bodyLineHeights[key] ?? bodyLineHeightPx(px), minRatio),
    ]),
  );
};

/**
 * Category font on the `body` ladder: same sizes, same weights, leading
 * floored per category (as px lengths), tracking neutral. `size={true}` reads
 * the `4` step, so the default label lands on `body`'s 15/23.
 */
export const createCategoryFont = (category: FontCategory, family: string): GenericFont =>
  createFont({
    family,
    size: bodySizes,
    lineHeight: pxLengths(categoryLineHeights(category)),
    weight: bodyWeights,
    letterSpacing: neutralTracking(bodySizes),
  });

export const defaultHeadingFont = createInterFont(
  {
    face: interFaces,
    size: headingSizes,
    lineHeight: pxLengths(numbers(v5Heading.lineHeight)),
    weight: plain<string>(v5Heading.weight),
    letterSpacing: trackingFor(headingSizes),
  },
  { sizeSize: (size) => size },
);

export const defaultBodyFont = createInterFont(
  {
    face: interFaces,
    size: bodySizes,
    lineHeight: pxLengths(bodyLineHeights),
    weight: bodyWeights,
    letterSpacing: trackingFor(bodySizes),
  },
  { sizeSize: (size) => size },
);

export const defaultSerifFont = createCategoryFont('serif', fontFamilyStacks.serif);
export const defaultMonoFont = createCategoryFont('mono', fontFamilyStacks.mono);
export const defaultSlabFont = createCategoryFont('slab', fontFamilyStacks.slab);
export const defaultRoundedFont = createCategoryFont('rounded', fontFamilyStacks.rounded);
export const defaultCondensedFont = createCategoryFont('condensed', fontFamilyStacks.condensed);
export const defaultCursiveFont = createCategoryFont('cursive', fontFamilyStacks.cursive);
export const defaultHandwritingFont = createCategoryFont('handwriting', fontFamilyStacks.handwriting);
export const defaultPixelFont = createCategoryFont('pixel', fontFamilyStacks.pixel);
export const defaultBlackletterFont = createCategoryFont('blackletter', fontFamilyStacks.blackletter);
export const defaultGeometricFont = createCategoryFont('geometric', fontFamilyStacks.geometric);

/** All purpose + category fonts registered by `createDefaultThemeConfig`. */
export const defaultFonts = {
  heading: defaultHeadingFont,
  body: defaultBodyFont,
  serif: defaultSerifFont,
  mono: defaultMonoFont,
  slab: defaultSlabFont,
  rounded: defaultRoundedFont,
  condensed: defaultCondensedFont,
  cursive: defaultCursiveFont,
  handwriting: defaultHandwritingFont,
  pixel: defaultPixelFont,
  blackletter: defaultBlackletterFont,
  geometric: defaultGeometricFont,
} as const;
