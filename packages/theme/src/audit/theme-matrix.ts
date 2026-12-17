/**
 * Theme-matrix invariance + no-breakage assertions.
 *
 * The theme matrix sweeps every story cell across the globals axes
 * (scheme × theme color × preset) and holds TWO separate assertions,
 * never one:
 *
 *  1. GEOMETRY INVARIANCE across the THEME axis — switching the theme
 *     color may repaint ink, never move a box. Color is the one axis
 *     whose whole contract is "paint only" (RECIPE-INPUTS: size
 *     recipes are generated from inputs at config time; Tamagui color
 *     themes stay the color path). Any geometry delta across colors
 *     means a recipe consumed a theme option.
 *
 *  2. NO-BREAKAGE across the PRESET axis — presets are EXPECTED to move
 *     pixels (boldPreset flips radius/border/weight/space; heroPreset
 *     moves the page title scale), so geometry equality is deliberately
 *     NOT asserted there. What must hold in every preset cell: the story
 *     renders, structural values stay on the knob scales
 *     (runConstraintAudit off-scale count vs the default cell), and text
 *     ink keeps the WCAG floor (evaluateTextContrast). Conveying SVG
 *     glyphs also receive an absolute 3:1 gate in every matrix cell.
 *
 * MEASURING RULE: every text assertion here measures TEXT NODES — the
 * computed style of the element that DIRECTLY contains the text, and the
 * Range-measured rect of the text itself — never the story frame. The
 * frame's font-family is always Inter and its color is not the ink
 * (that trap has shipped wrong fixes before).
 * SVG measurements read descendant fill/stroke, including opacity. The
 * bounded model handles single-ink shapes over a resolved solid backdrop;
 * gradients, masks, filters, multicolor and unsupported group composition
 * stay named and unverified. Explicitly declared charts route to a separate
 * proof channel measuring ordered mark paint and SVG text. Geometry claims
 * without a measured certificate stay unverified. Image-file SVGs, CSS glyphs and icon fonts
 * are outside this channel's coverage.
 *
 * `captureMatrixSnapshot` is completely self-contained (no imports, no
 * closures) so it can be passed straight to Playwright's
 * `page.evaluate(captureMatrixSnapshot)`, exactly like
 * `runConstraintAudit`. The comparators are pure Node-side functions so
 * vitest can hold them to the tripwire tests without a browser.
 */

import { aaTextContrastRatio, measureContrast, minContrastRatio } from '../theme/color-rules';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface MatrixRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MatrixElementGeometry {
  /** Stable structural path from the story root (tag:index-among-same-tag). */
  key: string;
  tag: string;
  rect: MatrixRect;
  /**
   * Geometry-bearing computed properties. The theme axis must never move
   * any of these; color properties are deliberately absent.
   */
  props: Record<string, string>;
  /** Range-measured rect of the element's DIRECT text nodes, when any. */
  textRect?: MatrixRect;
}

export interface MatrixTextSample {
  /** Structural key of the element that DIRECTLY contains the text node. */
  key: string;
  /** First characters of the text node (identification only). */
  text: string;
  /** Composited ink color as #rrggbb (alpha already blended over background). */
  color: string;
  /** Composited effective background as #rrggbb. */
  background: string;
  /** False when no opaque backdrop could be resolved (gradient/image/alpha chain). */
  backgroundResolved: boolean;
  /** True when a background-image/gradient sits between text and backdrop. */
  overImage: boolean;
  fontSizePx: number;
  fontWeightNum: number;
  rect: MatrixRect;
}

export type IconExclusion = 'disabled-control' | 'decorative-standalone' | 'hidden';
export type IconUnmeasurableReason =
  | 'unresolved-backdrop'
  | 'masked-or-filtered'
  | 'use-indirection'
  | 'unsupported-paint'
  | 'unsupported-compositing'
  | 'multicolor'
  | 'no-paint';

export interface MatrixIconSample {
  key: string;
  /** Name of the control owning this glyph, or the standalone SVG's name. */
  context: string;
  status: 'conveying' | IconExclusion;
  background: string;
  backgroundResolved: boolean;
  overImage: boolean;
  /** Actual descendant ink, alpha-composited over the effective backdrop. */
  paint?: string;
  paintKinds?: ('fill' | 'stroke')[];
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- field of the exported MatrixIconSample snapshot; renaming it breaks snapshot consumers
  shapeCount: number;
  distinctPaints: number;
  unmeasurable?: IconUnmeasurableReason;
  rect: MatrixRect;
}

export interface IconContrastViolation {
  key: string;
  context: string;
  paint: string;
  background: string;
  ratio: number;
  required: number;
}

export interface IconUnverified {
  key: string;
  context: string;
  reason: IconUnmeasurableReason;
}

export interface IconContrastResult {
  /** Absolute verdict. Unverified conveying paint cannot produce a pass. */
  ok: boolean;
  candidates: number;
  measured: number;
  violations: IconContrastViolation[];
  unverified: IconUnverified[];
  excludedDisabled: number;
  excludedDecorative: number;
  excludedHidden: number;
}

export type ChartKind = 'bar' | 'pie' | 'donut' | 'line' | 'area';
export type ChartUnmeasurableReason =
  | IconUnmeasurableReason
  | 'unknown-kind'
  | 'no-marks'
  | 'hidden-chart'
  | 'unverified-separation'
  | 'incomplete-datum-text'
  | 'unsupported-overlap';

export interface MatrixChartPaint {
  key: string;
  label: string;
  background: string;
  paint?: string;
  unmeasurable?: ChartUnmeasurableReason;
}

export interface MatrixChartSample {
  key: string;
  kind: string;
  context: string;
  label: string;
  background: string;
  backgroundResolved: boolean;
  marks: MatrixChartPaint[];
  labels: MatrixChartPaint[];
  /** Explicit thin axis/grid lines. Never treated as data-mark ink. */
  chrome?: MatrixChartPaint[];
  /** Painted drawables outside the declared mark/text/chrome channels. */
  unaccountedPaint?: MatrixChartPaint[];
  /** A component declaration is recorded, never accepted as geometry proof. */
  separation: { declared: boolean; method?: 'rect-bounds' | 'eroded-arc'; minimumGapPx?: number };
  datumText: {
    declared: boolean;
    expected: number;
    observed: number;
    complete: boolean;
    viewId?: string;
    expectedValues?: string;
    verification?: 'opened-dialog';
    failure?: string;
  };
  unmeasurable?: ChartUnmeasurableReason;
}

export type ChartProofRule = 'mark-backdrop' | 'adjacent-pair' | 'axis-text' | 'missing-label';

export interface ChartProofViolation {
  key: string;
  context: string;
  rule: ChartProofRule;
  paint?: string;
  background?: string;
  ratio?: number;
  required?: number;
}

export interface ChartProofResult {
  ok: boolean;
  candidates: number;
  measured: number;
  marksMeasured: number;
  labelsMeasured: number;
  byKind: Record<string, number>;
  violations: ChartProofViolation[];
  unverified: { key: string; context: string; reason: ChartUnmeasurableReason }[];
}

export interface MatrixSnapshot {
  /** False when the story root is missing or empty — always a failure. */
  storyRendered: boolean;
  geometry: MatrixElementGeometry[];
  textSamples: MatrixTextSample[];
  iconSamples: MatrixIconSample[];
  chartSamples: MatrixChartSample[];
  /** All top-level SVG roots inside the audited story, including hidden roots. */
  svgRootCount: number;
}

export interface GeometryMove {
  key: string;
  property: string;
  before: string;
  after: string;
}

export interface GeometryDiff {
  identical: boolean;
  /** Elements present in `before` but missing in `after`. */
  removedKeys: string[];
  /** Elements present in `after` but missing in `before`. */
  addedKeys: string[];
  moves: GeometryMove[];
}

export interface TextContrastViolation {
  key: string;
  text: string;
  color: string;
  background: string;
  ratio: number;
  required: number;
}

export interface TextContrastResult {
  measured: number;
  unmeasurable: number;
  violations: TextContrastViolation[];
}

// ── Browser-side capture (self-contained for page.evaluate) ──────────────────

type Rgb = [number, number, number];
type Ink = [number, number, number, number];

/** The resolved backdrop behind an element. */
interface Backdrop {
  hex: string;
  resolved: boolean;
  overImage: boolean;
}

/** What one walk up the ancestor chain collected while looking for an opaque backdrop. */
interface BackdropWalk {
  layers: Ink[];
  overImage: boolean;
  opaqueBase: Rgb | null;
}

/** A drawable known to paint, with the style and box its ink is measured from. */
interface PaintedDrawable {
  style: CSSStyleDeclaration;
  bounds: DOMRect;
}

/** What chart paint sampling needs besides the drawable itself. */
interface ChartPaintContext {
  backdrop: Backdrop;
  certified: ReadonlySet<Element>;
}

/** The numeric half of an eroded-arc pie slice declaration. */
interface PieSlice {
  start: number;
  end: number;
  inner: number;
  outer: number;
  span: number;
}

/** The mask elements a pie mark references. */
interface PieMaskNodes {
  definitions: Element;
  mask: Element;
  boundary: Element;
}

/** A pie mark plus everything its mask certification reads. */
interface PieMaskContext extends PieMaskNodes {
  mark: Element;
  markStyle: CSSStyleDeclaration;
  slice: PieSlice;
  d: string;
  referenceId: string;
}

/** One pie mark whose eroded-arc mask was independently re-derived. */
interface PieProof extends PieSlice {
  mark: Element;
  matrix: number[];
  gap: number;
}

/**
 * Captures geometry, direct text ink and SVG glyph paint in the rendered story.
 *
 * Self-contained by construction — pass directly to
 * `page.evaluate(captureMatrixSnapshot)`. Every helper therefore lives inside
 * this function: only its body is serialized into the page.
 */
export const captureMatrixSnapshot = (): MatrixSnapshot => {
  /* oxlint-disable unicorn/consistent-function-scoping -- page.evaluate serializes this function alone, so every helper must live inside it */
  // parseFloat tolerates unit suffixes ('2px', '50%'); Number() would turn those into NaN.
  const toFloat = Number.parseFloat;
  const NONE = 'none';
  const UNRESOLVED_BACKDROP = 'unresolved-backdrop' as const;
  const UNSUPPORTED_PAINT = 'unsupported-paint' as const;
  const FULL_TURN = Math.PI * 2;
  const NON_PAINTING = 'defs, clipPath, mask, pattern, marker, symbol';
  const ICON_DRAWABLES = 'path, rect, circle, ellipse, line, polyline, polygon, text, tspan';
  const CHART_DRAWABLES = 'path, rect, circle, ellipse, line, polyline, polygon, image, foreignObject, use';
  const MARK_TAGS = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
  const DISABLED_SELECTOR = '[disabled], [aria-disabled="true"], [data-disabled="true"]';
  const DECORATIVE_SELECTOR = '[aria-hidden="true"], [role="presentation"], [role="none"]';
  const CONTROLS =
    'button, a[href], label, summary, [data-mp-input-box], [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="option"], [role="combobox"]';
  const SKIP_TAGS = new Set(['script', 'style', 'link', 'meta', 'head', 'title', 'noscript', 'br', 'wbr', 'template']);
  const GEOMETRY_PROPS = [
    'borderTopLeftRadius',
    'borderTopRightRadius',
    'borderBottomLeftRadius',
    'borderBottomRightRadius',
    'borderTopWidth',
    'borderRightWidth',
    'borderBottomWidth',
    'borderLeftWidth',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'rowGap',
    'columnGap',
    'fontSize',
    'fontWeight',
    'fontFamily',
    'lineHeight',
    'letterSpacing',
  ] as const;

  const geometry: MatrixElementGeometry[] = [];
  const textSamples: MatrixTextSample[] = [];
  const iconSamples: MatrixIconSample[] = [];
  const chartSamples: MatrixChartSample[] = [];
  const capturedSvgRoots = new Set<Element>();

  // dataset exists on HTMLElement and SVGElement; no other node kind in a story carries data attributes.
  const dataOf = (el: Element): DOMStringMap =>
    el instanceof HTMLElement || el instanceof SVGElement ? el.dataset : {};

  /** A CSS value that does something (neither empty nor `none`). */
  const hasEffect = (value: string): boolean => value !== '' && value !== NONE;

  /** `el` and its ancestors, nearest first, stopping before `stop`. */
  const lineage = (from: Element, stop: Element | null = null): Element[] => {
    const nodes: Element[] = [];
    for (let node: Element | null = from; node && node !== stop; node = node.parentElement) {
      nodes.push(node);
    }
    return nodes;
  };

  const roundTo = (value: number, steps: number) => Math.round(value * steps) / steps;
  const round = (n: number) => roundTo(n, 4);
  const roundMilli = (value: number) => roundTo(value, 1000);

  const toRect = (r: DOMRect) => ({
    x: round(r.x),
    y: round(r.y),
    w: round(r.width),
    h: round(r.height),
  });

  const alphaValue = (raw: string) => (raw.endsWith('%') ? toFloat(raw) / 100 : toFloat(raw));

  const RGB_FUNCTION =
    /^rgba?\(\s*(?<r>[\d.]+)[\s,]+(?<g>[\d.]+)[\s,]+(?<b>[\d.]+)(?:[\s,/]+(?<alpha>[\d.%]+))?\s*\)$/u;

  const parseRgbFunction = (s: string): Ink | null => {
    const groups = RGB_FUNCTION.exec(s)?.groups;
    if (!groups) {
      return null;
    }
    const { r, g, b, alpha } = groups;
    return [toFloat(r), toFloat(g), toFloat(b), alpha === undefined ? 1 : alphaValue(alpha)];
  };

  // rgb()/rgba() → [r,g,b,a]; anything else → null (gradients, keywords).
  const parseCssColor = (raw: string): Ink | null => {
    const s = raw.trim().toLowerCase();
    return s === 'transparent' ? [0, 0, 0, 0] : parseRgbFunction(s);
  };

  const toHex = (rgb: Rgb): string => {
    const channels = rgb.map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0'),
    );
    return `#${channels.join('')}`;
  };

  // Composite `top` (with alpha) over opaque `bottom`.
  const blend = (top: Ink, bottom: Rgb): Rgb => {
    const [topR, topG, topB, a] = top;
    const [bottomR, bottomG, bottomB] = bottom;
    return [topR * a + bottomR * (1 - a), topG * a + bottomG * (1 - a), topB * a + bottomB * (1 - a)];
  };

  const rgbOfHex = (hex: string): Rgb => [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];

  const paintsImage = (cs: CSSStyleDeclaration, node: Element): boolean =>
    hasEffect(cs.backgroundImage) || dataOf(node).mpoChartBackdrop === 'patterned';

  /** Walks up from `el` collecting backgroundColor layers until one is opaque. */
  const walkBackdrop = (el: Element): BackdropWalk => {
    const layers: Ink[] = [];
    let overImage = false;
    for (const node of lineage(el)) {
      const cs = getComputedStyle(node);
      overImage ||= paintsImage(cs, node);
      const parsed = parseCssColor(cs.backgroundColor);
      if (parsed && parsed[3] >= 0.999) {
        return { layers, overImage, opaqueBase: [parsed[0], parsed[1], parsed[2]] };
      }
      if (parsed && parsed[3] > 0) {
        layers.push(parsed);
      }
    }
    return { layers, overImage, opaqueBase: null };
  };

  /**
   * Effective backdrop behind an element: walk ancestors collecting
   * backgroundColor layers until one is opaque, then composite downward.
   * Reports whether the chain actually resolved and whether a
   * background-image sits in it.
   */
  const effectiveBackground = (el: Element): Backdrop => {
    const { layers, overImage, opaqueBase } = walkBackdrop(el);
    if (!opaqueBase) {
      // No opaque layer up the chain — an honest measurement is impossible.
      return { hex: '#ffffff', resolved: false, overImage };
    }
    let composited = opaqueBase;
    for (const layer of layers.toReversed()) {
      composited = blend(layer, composited);
    }
    return { hex: toHex(composited), resolved: !overImage, overImage };
  };

  // Multiplied opacity from the element up to the root.
  const effectiveOpacity = (el: Element): number => {
    let o = 1;
    for (const node of lineage(el)) {
      const v = toFloat(getComputedStyle(node).opacity);
      if (!Number.isNaN(v)) {
        o *= v;
      }
    }
    return o;
  };

  const isCollapsed = (style: CSSStyleDeclaration): boolean =>
    style.visibility === 'hidden' || style.visibility === 'collapse';

  const hasBox = (rect: DOMRect): boolean => rect.width > 0 || rect.height > 0;

  const visible = (node: Element): boolean =>
    !isCollapsed(getComputedStyle(node)) && hasBox(node.getBoundingClientRect()) && effectiveOpacity(node) > 0;

  const hasMarkers = (style: CSSStyleDeclaration): boolean =>
    [style.markerStart, style.markerMid, style.markerEnd].some(hasEffect);

  const pathTokens = (path: string): string => {
    const tokens: string[] =
      path
        .replaceAll(/^path\(["']?|["']?\)$/gu, '')
        .match(/[a-zA-Z]|[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][-+]?\d+)?/gu) ?? [];
    return JSON.stringify(tokens.map((token) => (Number.isNaN(Number(token)) ? token : Number(token))));
  };

  // ── Names ───────────────────────────────────────────────────────────────────

  const labelledByName = (el: Element): string => {
    const ids = el.getAttribute('aria-labelledby');
    if (ids === null || ids === '') {
      return '';
    }
    return (
      ids
        .split(/\s+/u)
        // oxlint-disable-next-line unicorn/prefer-query-selector -- aria-labelledby tokens are raw ids; getElementById needs no CSS escaping
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
        .trim()
        .slice(0, 100)
    );
  };

  const labelText = (el: Element): string => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: 'labels' in el means a labelable form control, and every such control types `labels` as NodeListOf<HTMLLabelElement> | null
    const labels = 'labels' in el ? (el.labels as NodeListOf<HTMLLabelElement> | null) : null;
    return labels ? [...labels].map((label) => label.textContent ?? '').join(' ') : '';
  };

  const attributeOrTextName = (el: Element): string => {
    const candidates = [el.getAttribute('aria-label'), labelText(el), el.getAttribute('title'), el.textContent];
    const name = candidates.find((candidate) => candidate !== null && candidate !== '') ?? '';
    return name.trim().slice(0, 100);
  };

  const accessibleName = (el: Element): string => labelledByName(el) || attributeOrTextName(el);

  // Compound fields put their glyph beside the named input. aria-hidden on
  // that glyph avoids a duplicate AT stop; it does not make its paint optional.
  const inputName = (input: Element): string => {
    const name = accessibleName(input);
    if (name !== '') {
      return name;
    }
    const placeholder = input.getAttribute('placeholder');
    return placeholder === null || placeholder === '' ? 'input' : placeholder;
  };

  const inputBoxName = (el: Element): string | undefined => {
    const input = el.querySelector('input, textarea, select');
    return input ? inputName(input) : undefined;
  };

  const controlName = (el: Element): string =>
    (el.matches('[data-mp-input-box]') ? inputBoxName(el) : undefined) ?? accessibleName(el);

  // ── Ink ─────────────────────────────────────────────────────────────────────

  const hasBackground = (cs: CSSStyleDeclaration): boolean => (parseCssColor(cs.backgroundColor)?.[3] ?? 0) > 0;

  const blendsGroup = (cs: CSSStyleDeclaration): boolean => Boolean(cs.mixBlendMode) && cs.mixBlendMode !== 'normal';

  const unsupportedCompositing = (el: Element): boolean => {
    let backgroundInGroup = false;
    return lineage(el).some((node) => {
      const cs = getComputedStyle(node);
      backgroundInGroup ||= hasBackground(cs);
      // Alpha on a group containing a background changes both sides of the
      // contrast pair. Multiplying only ink alpha would invent a measurement.
      return (backgroundInGroup && toFloat(cs.opacity) < 1) || blendsGroup(cs);
    });
  };

  const paintsFill = (drawable: Element, bounds: DOMRect): boolean =>
    drawable.tagName.toLowerCase() !== 'line' && bounds.width !== 0 && bounds.height !== 0;

  const paintsStroke = (style: CSSStyleDeclaration): boolean => {
    const strokeWidth = toFloat(style.strokeWidth);
    return !Number.isNaN(strokeWidth) && strokeWidth > 0;
  };

  const paintingKinds = (drawable: Element, style: CSSStyleDeclaration, bounds: DOMRect) =>
    (['fill', 'stroke'] as const).filter((kind) =>
      kind === 'fill' ? paintsFill(drawable, bounds) : paintsStroke(style),
    );

  const paintOpacity = (kind: 'fill' | 'stroke', style: CSSStyleDeclaration): number => {
    const opacity = alphaValue(kind === 'fill' ? style.fillOpacity : style.strokeOpacity);
    return Number.isFinite(opacity) ? opacity : 1;
  };

  /** The ink one paint kind lays down: undefined when it paints nothing, null when it cannot be read. */
  const readInk = (kind: 'fill' | 'stroke', style: CSSStyleDeclaration, drawable: Element): Ink | null | undefined => {
    const raw = style[kind].trim().toLowerCase();
    if (raw === NONE) {
      return undefined;
    }
    const ink = parseCssColor(raw === 'currentcolor' ? style.color : raw);
    if (ink) {
      ink[3] *= paintOpacity(kind, style) * effectiveOpacity(drawable);
    }
    return ink;
  };

  /**
   * Adds the blended fill / stroke inks one SVG drawable paints over `background`
   * to `paints`, and the kinds that painted to `kinds`.
   * @returns false when a paint cannot be read (a gradient, a keyword), true otherwise
   */
  const addInkPaints = (
    drawable: Element,
    style: CSSStyleDeclaration,
    bounds: DOMRect,
    background: Rgb,
    paints: Set<string>,
    kinds: Set<'fill' | 'stroke'>,
  ): boolean => {
    for (const kind of paintingKinds(drawable, style, bounds)) {
      const ink = readInk(kind, style, drawable);
      if (ink === null) {
        return false;
      }
      if (ink !== undefined && ink[3] > 0) {
        paints.add(toHex(blend(ink, background)));
        kinds.add(kind);
      }
    }
    return true;
  };

  /** A drawable that is inside the icon, shown, and has a length to paint along. */
  const isHiddenDrawable = (drawable: Element, root: Element, style: CSSStyleDeclaration): boolean => {
    const hiddenGroup = lineage(drawable, root).some((node) => getComputedStyle(node).display === NONE);
    const hiddenStyle = style.display === NONE || isCollapsed(style);
    return hiddenGroup || hiddenStyle || effectiveOpacity(drawable) === 0;
  };

  const hasNoLength = (drawable: Element): boolean =>
    typeof SVGGeometryElement !== 'undefined' &&
    drawable instanceof SVGGeometryElement &&
    drawable.getTotalLength() === 0;

  const paintedDrawable = (drawable: Element, root: Element): PaintedDrawable | undefined => {
    // Definitions do not paint until referenced; <use> is scoped out by the caller.
    if (drawable.closest(NON_PAINTING)) {
      return undefined;
    }
    const style = getComputedStyle(drawable);
    if (isHiddenDrawable(drawable, root, style)) {
      return undefined;
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: the selector above yields only SVG painting elements, all of which are SVGGraphicsElement
    const bounds = (drawable as SVGGraphicsElement).getBBox();
    return hasNoLength(drawable) ? undefined : { style, bounds };
  };

  // ── Icons ───────────────────────────────────────────────────────────────────

  const isIconHidden = (el: Element, cs: CSSStyleDeclaration, rect: DOMRect): boolean =>
    isCollapsed(cs) || rect.width === 0 || rect.height === 0 || effectiveOpacity(el) === 0;

  const excludedIconStatus = (el: Element, cs: CSSStyleDeclaration, rect: DOMRect): IconExclusion | undefined => {
    if (isIconHidden(el, cs, rect)) {
      return 'hidden';
    }
    return el.closest(DISABLED_SELECTOR) ? 'disabled-control' : undefined;
  };

  const owningControl = (el: Element): Element | null => {
    let named: Element | null = el.closest(CONTROLS);
    while (named && !controlName(named)) {
      named = named.parentElement?.closest(CONTROLS) ?? null;
    }
    return named;
  };

  const isFilteredOrMasked = (node: Element): boolean => {
    const style = getComputedStyle(node);
    return hasEffect(style.filter) || hasEffect(style.maskImage);
  };

  /** Why the icon cannot be measured before any of its shapes are read. */
  const iconPreflight = (el: Element, backdrop: Backdrop): IconUnmeasurableReason | undefined => {
    if (!backdrop.resolved) {
      return UNRESOLVED_BACKDROP;
    }
    if (el.querySelector('use')) {
      return 'use-indirection';
    }
    const paintNodes = [el, ...el.querySelectorAll('*'), ...lineage(el).slice(1)];
    return paintNodes.some(isFilteredOrMasked) ? 'masked-or-filtered' : undefined;
  };

  /** Why one painting drawable cannot be measured, or undefined after its ink was added. */
  const addDrawableInk = (
    drawable: Element,
    painted: PaintedDrawable,
    background: Rgb,
    paints: Set<string>,
    kinds: Set<'fill' | 'stroke'>,
  ): IconUnmeasurableReason | undefined => {
    if (unsupportedCompositing(drawable)) {
      return 'unsupported-compositing';
    }
    const unreadable =
      hasMarkers(painted.style) || !addInkPaints(drawable, painted.style, painted.bounds, background, paints, kinds);
    return unreadable ? UNSUPPORTED_PAINT : undefined;
  };

  const iconPaintVerdict = (paints: Set<string>, kinds: Set<'fill' | 'stroke'>): Partial<MatrixIconSample> => {
    if (paints.size === 0) {
      return { unmeasurable: 'no-paint' };
    }
    return paints.size > 1 ? { unmeasurable: 'multicolor' } : { paint: [...paints][0], paintKinds: [...kinds] };
  };

  const measureIconPaint = (el: Element, backdrop: Backdrop): Partial<MatrixIconSample> => {
    const background = rgbOfHex(backdrop.hex);
    const paints = new Set<string>();
    const kinds = new Set<'fill' | 'stroke'>();
    let paintedCount = 0;
    for (const drawable of el.querySelectorAll(ICON_DRAWABLES)) {
      const painted = paintedDrawable(drawable, el);
      if (painted) {
        paintedCount += 1;
        const reason = addDrawableInk(drawable, painted, background, paints, kinds);
        if (reason) {
          // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- field of the exported MatrixIconSample snapshot
          return { shapeCount: paintedCount, unmeasurable: reason };
        }
      }
    }
    // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- field of the exported MatrixIconSample snapshot
    return { shapeCount: paintedCount, distinctPaints: paints.size, ...iconPaintVerdict(paints, kinds) };
  };

  const ownedIconVerdict = (el: Element, backdrop: Backdrop): Partial<MatrixIconSample> => {
    const owner = owningControl(el);
    if (!owner && el.closest(DECORATIVE_SELECTOR)) {
      return { status: 'decorative-standalone' };
    }
    const reason = iconPreflight(el, backdrop);
    return {
      ...(owner && { context: controlName(owner) }),
      ...(reason ? { unmeasurable: reason } : measureIconPaint(el, backdrop)),
    };
  };

  const collectIcon = (el: Element, key: string, cs: CSSStyleDeclaration): void => {
    if (el.tagName.toLowerCase() !== 'svg' || el.parentElement?.closest('svg')) {
      return;
    }
    const backdrop = effectiveBackground(el);
    const rect = el.getBoundingClientRect();
    const sample: MatrixIconSample = {
      key,
      context: accessibleName(el),
      status: 'conveying',
      background: backdrop.hex,
      backgroundResolved: backdrop.resolved,
      overImage: backdrop.overImage,
      // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- field of the exported MatrixIconSample snapshot
      shapeCount: 0,
      distinctPaints: 0,
      rect: toRect(rect),
    };
    iconSamples.push(sample);
    const excluded = excludedIconStatus(el, cs, rect);
    Object.assign(sample, excluded ? { status: excluded } : ownedIconVerdict(el, backdrop));
  };

  // ── Pie mask certification ──────────────────────────────────────────────────

  const isErodedArcMark = (mark: Element): boolean =>
    mark.tagName.toLowerCase() === 'path' && dataOf(mark).mpoChartMask === 'eroded-arc-v1';

  const sliceNumbers = (mark: Element): number[] | null => {
    const values = (dataOf(mark).mpoChartSlice ?? '').split(',').map(Number);
    return values.length === 4 && values.every(Number.isFinite) ? values : null;
  };

  const parseSlice = (mark: Element): PieSlice | null => {
    const values = isErodedArcMark(mark) ? sliceNumbers(mark) : null;
    if (values === null) {
      return null;
    }
    const [start, end, inner, outer] = values;
    return { start, end, inner, outer, span: end - start };
  };

  const spanIsValid = ({ start, end, span }: PieSlice): boolean =>
    start >= 0 && end <= FULL_TURN + 1e-9 && span > 0 && span < FULL_TURN;

  const ringIsValid = (slice: PieSlice): boolean => slice.inner >= 0 && slice.outer > slice.inner;

  /** Whether both radial margins and the slice's own width clear the 1px floor. */
  const sliceHasRoom = ({ inner, outer, span }: PieSlice): boolean => {
    const radius = (inner + outer) / 2;
    const projection = Math.min(outer, Math.max(inner, radius * Math.cos(span / 2)));
    const radialDistance = Math.sqrt(
      Math.max(0, radius ** 2 + projection ** 2 - 2 * radius * projection * Math.cos(span / 2)),
    );
    return !(outer - radius <= 1.002 || radius - inner <= 1.002 || radialDistance <= 1.002);
  };

  const isPlausibleSlice = (slice: PieSlice): boolean =>
    spanIsValid(slice) && ringIsValid(slice) && sliceHasRoom(slice);

  // Certification checks the original partition as well as the mask. A
  // matching mask on arbitrary overlapping paths would not prove a gap.
  const validSlice = (mark: Element): PieSlice | null => {
    const slice = parseSlice(mark);
    return slice !== null && isPlausibleSlice(slice) ? slice : null;
  };

  const arcPoint = (radius: number, angle: number): string =>
    `${roundMilli(radius * Math.cos(angle - Math.PI / 2))},${roundMilli(radius * Math.sin(angle - Math.PI / 2))}`;

  const maskArcPath = ({ start, end, inner, outer, span }: PieSlice): string => {
    const large = Number(span >= Math.PI);
    const innerEdge = inner
      ? `L${arcPoint(inner, end)}A${roundMilli(inner)},${roundMilli(inner)},0,${large},0,${arcPoint(inner, start)}Z`
      : 'L0,0Z';
    return `M${arcPoint(outer, start)}A${roundMilli(outer)},${roundMilli(outer)},0,${large},1,${arcPoint(outer, end)}${innerEdge}`;
  };

  const maskReferenceId = (mark: Element): string | undefined =>
    /^url\(["']?#(?<id>[^"')]+)["']?\)$/u.exec(mark.getAttribute('mask') ?? '')?.groups?.id;

  const uniqueMask = (id: string, chart: Element): Element | null => {
    const matches = [...document.querySelectorAll('[id]')].filter((node) => node.id === id);
    const [mask] = matches;
    return matches.length === 1 && mask.tagName.toLowerCase() === 'mask' && chart.contains(mask) ? mask : null;
  };

  const isMaskDefinitions = (definitions: Element, mark: Element): boolean =>
    definitions.tagName.toLowerCase() === 'defs' && definitions.parentElement === mark.parentElement;

  const singleBoundary = (mask: Element, d: string): Element | null => {
    const [boundary] = mask.children;
    return mask.children.length === 1 && boundary.tagName.toLowerCase() === 'path' && boundary.getAttribute('d') === d
      ? boundary
      : null;
  };

  const referencedMask = (mark: Element, chart: Element): { referenceId: string; mask: Element } | null => {
    const referenceId = maskReferenceId(mark);
    if (referenceId === undefined) {
      return null;
    }
    const mask = uniqueMask(referenceId, chart);
    return mask ? { referenceId, mask } : null;
  };

  const maskNodes = (mark: Element, mask: Element, d: string): PieMaskNodes | null => {
    const definitions = mask.parentElement;
    const boundary = singleBoundary(mask, d);
    return definitions && boundary && isMaskDefinitions(definitions, mark) ? { definitions, mask, boundary } : null;
  };

  const pieMaskContext = (mark: Element, chart: Element, slice: PieSlice, d: string): PieMaskContext | null => {
    const referenced = referencedMask(mark, chart);
    const nodes = referenced && maskNodes(mark, referenced.mask, d);
    const { referenceId = '' } = referenced ?? {};
    return nodes ? { mark, markStyle: getComputedStyle(mark), slice, d, referenceId, ...nodes } : null;
  };

  /** The painted `d` property, when CSS overrides the attribute, spells the same path. */
  const paintedPathMatches = (style: CSSStyleDeclaration, d: string): boolean => {
    // CSS can replace presentation attributes, including the actual path.
    const painted = style.getPropertyValue('d');
    return !painted || pathTokens(painted) === pathTokens(d);
  };

  const urlTarget = (value: string): string | undefined =>
    /^url\(["']?(?<target>[^"')]+)["']?\)$/u.exec(value)?.groups?.target;

  const isSameDocumentUrl = (target: string, referenceId: string): boolean => {
    try {
      return new URL(target, document.baseURI).href === new URL(`#${referenceId}`, document.URL).href;
    } catch {
      // An unparsable reference proves nothing, so the mask is simply not certified.
      return false;
    }
  };

  const maskResolvesToReference = ({ markStyle, referenceId }: PieMaskContext): boolean => {
    const target = urlTarget(markStyle.maskImage);
    return (
      target !== undefined &&
      ['match-source', 'luminance'].includes(markStyle.maskMode) &&
      isSameDocumentUrl(target, referenceId)
    );
  };

  const maskUnitsAreUserSpace = ({ mask }: PieMaskContext): boolean =>
    mask.getAttribute('maskUnits') === 'userSpaceOnUse' &&
    mask.getAttribute('maskContentUnits') === 'userSpaceOnUse' &&
    getComputedStyle(mask).getPropertyValue('mask-type') === 'luminance';

  const maskCoversRing = ({ mask, slice }: PieMaskContext): boolean => {
    const reach = slice.outer + 2;
    const bounds = { x: -reach, y: -reach, width: reach * 2, height: reach * 2 };
    return Object.entries(bounds).every(([name, value]) => Number(mask.getAttribute(name)) === value);
  };

  const transformedOrFiltered = (style: CSSStyleDeclaration): boolean =>
    style.transform !== NONE || style.filter !== NONE || style.maskImage !== NONE;

  const concealedStyle = (style: CSSStyleDeclaration): boolean =>
    style.clipPath !== NONE || style.opacity !== '1' || style.visibility !== 'visible';

  const altersMaskNode = (node: Element): boolean => {
    const style = getComputedStyle(node);
    return transformedOrFiltered(style) || concealedStyle(style) || style.display === NONE || hasMarkers(style);
  };

  const maskNodesAreUnaltered = ({ definitions, mask, boundary }: PieMaskContext): boolean =>
    ![definitions, mask, boundary].some(altersMaskNode);

  const boundaryIsPlain = ({ boundary }: PieMaskContext): boolean => !unsupportedCompositing(boundary);

  const boundaryPaintMatches = (s: CSSStyleDeclaration): boolean =>
    s.fill === 'rgb(255, 255, 255)' && s.stroke === 'rgb(0, 0, 0)' && s.fillOpacity === '1' && s.strokeOpacity === '1';

  const boundaryStrokeMatches = (s: CSSStyleDeclaration): boolean =>
    toFloat(s.strokeWidth) === 2 &&
    s.strokeLinejoin === 'round' &&
    s.strokeLinecap === 'round' &&
    s.paintOrder === 'normal';

  const boundaryEffectsAbsent = (s: CSSStyleDeclaration): boolean =>
    s.vectorEffect === NONE && s.strokeDasharray === NONE;

  const BOUNDARY_STYLE_CHECKS: ((s: CSSStyleDeclaration) => boolean)[] = [
    boundaryPaintMatches,
    boundaryStrokeMatches,
    boundaryEffectsAbsent,
  ];

  const boundaryIsStyled = ({ boundary, d }: PieMaskContext): boolean => {
    const style = getComputedStyle(boundary);
    return BOUNDARY_STYLE_CHECKS.every((check) => check(style)) && paintedPathMatches(style, d);
  };

  const markPathMatches = ({ mark, markStyle, d }: PieMaskContext): boolean =>
    mark.getAttribute('d') === d && paintedPathMatches(markStyle, d) && markStyle.stroke === NONE;

  const PIE_MASK_CHECKS: ((ctx: PieMaskContext) => boolean)[] = [
    markPathMatches,
    maskResolvesToReference,
    maskUnitsAreUserSpace,
    maskCoversRing,
    maskNodesAreUnaltered,
    boundaryIsPlain,
    boundaryIsStyled,
  ];

  const isCertifiedMask = (ctx: PieMaskContext | null): ctx is PieMaskContext =>
    ctx !== null && PIE_MASK_CHECKS.every((check) => check(ctx));

  const isProjective = (node: Element): boolean => {
    const style = getComputedStyle(node);
    return style.transform.startsWith('matrix3d') || hasEffect(style.perspective);
  };

  /** Unit rotations can round one double below 2. Only the bounded arithmetic uncertainty at this boundary is snapped, never a visual tolerance. A representable shrink remains below the floor. */
  const snapGap = (gap: number): number => (Math.abs(gap - 2) <= 8 * Number.EPSILON ? 2 : gap);

  /** Smallest singular scale of a screen transform. */
  const smallestScale = (ctm: DOMMatrix): number => {
    // This two-hypot form avoids the squared discriminant's cancellation
    // near rotations, where the singular values are equal.
    const firstScale = Math.hypot(ctm.a + ctm.d, ctm.b - ctm.c);
    const secondScale = Math.hypot(ctm.a - ctm.d, ctm.b + ctm.c);
    return Math.abs(firstScale - secondScale) / 2;
  };

  const isUsableScale = (matrix: number[], smallest: number): boolean =>
    matrix.every(Number.isFinite) && Number.isFinite(smallest) && smallest > 0;

  const markPlacement = (mark: Element): { matrix: number[]; gap: number } | null => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: only <path> marks with the eroded-arc attribute reach this point, and <path> is an SVGGraphicsElement
    const ctm = (mark as SVGGraphicsElement).getScreenCTM();
    if (!ctm || lineage(mark).some(isProjective)) {
      return null;
    }
    const matrix = [ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f];
    const smallest = smallestScale(ctm);
    return isUsableScale(matrix, smallest) ? { matrix, gap: snapGap(2 * smallest * window.devicePixelRatio) } : null;
  };

  const provePieMark = (mark: Element, chart: Element): PieProof | null => {
    const slice = validSlice(mark);
    if (!slice) {
      return null;
    }
    const ctx = pieMaskContext(mark, chart, slice, maskArcPath(slice));
    if (!isCertifiedMask(ctx)) {
      return null;
    }
    const placement = markPlacement(mark);
    return placement && { mark, ...slice, ...placement };
  };

  const sameRing = (a: PieProof, b: PieProof): boolean => a.inner === b.inner && a.outer === b.outer;

  const sameMatrix = (a: PieProof, b: PieProof): boolean =>
    a.matrix.length === b.matrix.length && a.matrix.every((value, axis) => value === b.matrix[axis]);

  const continuesRing = (proof: PieProof, index: number, proven: PieProof[]): boolean => {
    const previousEnd = index > 0 ? proven[index - 1].end : 0;
    return sameRing(proof, proven[0]) && sameMatrix(proof, proven[0]) && Math.abs(proof.start - previousEnd) < 1e-9;
  };

  /** The proofs tile the whole ring, in order, on one ring and one transform. */
  const tilesRing = (proven: PieProof[], markCount: number): boolean => {
    const [first] = proven;
    const last = proven.at(-1);
    if (first === undefined || last === undefined) {
      return false;
    }
    const checks = [
      proven.length === markCount,
      proven.every((proof, index) => continuesRing(proof, index, proven)),
      Math.abs(first.start) < 1e-9,
      Math.abs(last.end - FULL_TURN) < 1e-9,
    ];
    return !checks.includes(false);
  };

  /** Records the eroded-arc separation on `sample` and returns the certified marks. */
  const certifyPieMasks = (chart: Element, marks: Element[], sample: MatrixChartSample): Set<Element> => {
    const certified = new Set<Element>();
    if ((sample.kind !== 'pie' && sample.kind !== 'donut') || marks.length <= 1) {
      return certified;
    }
    const proofs = marks.map((mark) => provePieMark(mark, chart));
    const proven = proofs.filter((proof): proof is PieProof => proof !== null);
    if (tilesRing(proven, proofs.length)) {
      for (const proof of proven) {
        certified.add(proof.mark);
      }
      sample.separation.method = 'eroded-arc';
      sample.separation.minimumGapPx = proven[0].gap;
    }
    return certified;
  };

  // ── Chart paint ─────────────────────────────────────────────────────────────

  const isMasked = (style: CSSStyleDeclaration, node: Element, drawable: Element, ctx: ChartPaintContext): boolean =>
    hasEffect(style.maskImage) && !(node === drawable && ctx.certified.has(drawable));

  const nodePaintBlock = (
    node: Element,
    drawable: Element,
    ctx: ChartPaintContext,
  ): ChartUnmeasurableReason | undefined => {
    const style = getComputedStyle(node);
    if (hasEffect(style.filter) || isMasked(style, node, drawable, ctx)) {
      return 'masked-or-filtered';
    }
    // SVG clip paths and CSS clipping can hide portions of a mark. This
    // bounded model does not certify the remaining painted shape.
    return hasEffect(style.clipPath) ? UNSUPPORTED_PAINT : undefined;
  };

  const lineagePaintBlock = (drawable: Element, ctx: ChartPaintContext): ChartUnmeasurableReason | undefined => {
    for (const node of lineage(drawable)) {
      const reason = nodePaintBlock(node, drawable, ctx);
      if (reason) {
        return reason;
      }
    }
    return undefined;
  };

  type PaintBlockRule = (drawable: Element, ctx: ChartPaintContext) => ChartUnmeasurableReason | undefined;

  /** In order: the first rule that names a reason decides the verdict. */
  const PAINT_BLOCK_RULES: PaintBlockRule[] = [
    (drawable) => (drawable.closest(NON_PAINTING) || !visible(drawable) ? 'no-paint' : undefined),
    (_drawable, ctx) => (ctx.backdrop.resolved ? undefined : UNRESOLVED_BACKDROP),
    lineagePaintBlock,
    (drawable) => (unsupportedCompositing(drawable) ? 'unsupported-compositing' : undefined),
    (drawable) => (hasMarkers(getComputedStyle(drawable)) ? UNSUPPORTED_PAINT : undefined),
  ];

  const paintBlockReason = (drawable: Element, ctx: ChartPaintContext): ChartUnmeasurableReason | undefined => {
    for (const rule of PAINT_BLOCK_RULES) {
      const reason = rule(drawable, ctx);
      if (reason) {
        return reason;
      }
    }
    return undefined;
  };

  const tryBoundingBox = (drawable: Element): DOMRect | null => {
    try {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: callers pass only SVG painting elements, which are SVGGraphicsElement; a non-graphics node would throw here and be reported unsupported
      return (drawable as SVGGraphicsElement).getBBox();
    } catch {
      // Safe to continue: a node without a box is reported as unsupported paint, never as a pass.
      return null;
    }
  };

  const inkVerdict = (paints: Set<string>): Pick<MatrixChartPaint, 'paint' | 'unmeasurable'> => {
    if (paints.size === 1) {
      return { paint: [...paints][0] };
    }
    return { unmeasurable: paints.size ? 'multicolor' : 'no-paint' };
  };

  const measureDrawablePaint = (drawable: Element, hex: string): Pick<MatrixChartPaint, 'paint' | 'unmeasurable'> => {
    const bounds = tryBoundingBox(drawable);
    const paints = new Set<string>();
    const readable =
      bounds !== null && addInkPaints(drawable, getComputedStyle(drawable), bounds, rgbOfHex(hex), paints, new Set());
    return readable ? inkVerdict(paints) : { unmeasurable: UNSUPPORTED_PAINT };
  };

  const paintSample = (
    drawable: Element,
    paintKey: string,
    label: string,
    ctx: ChartPaintContext,
  ): MatrixChartPaint => {
    const item: MatrixChartPaint = { key: paintKey, label, background: ctx.backdrop.hex };
    const blocked = paintBlockReason(drawable, ctx);
    return { ...item, ...(blocked ? { unmeasurable: blocked } : measureDrawablePaint(drawable, ctx.backdrop.hex)) };
  };

  const measureMark = (mark: Element, index: number, key: string, ctx: ChartPaintContext): MatrixChartPaint => {
    const paintKey = `${key}/mark:${index}`;
    const declared = dataOf(mark).mpoChartMark ?? '';
    if (MARK_TAGS.has(mark.tagName.toLowerCase())) {
      return paintSample(mark, paintKey, declared === '' ? `mark ${index + 1}` : declared, ctx);
    }
    return { key: paintKey, label: declared, background: ctx.backdrop.hex, unmeasurable: UNSUPPORTED_PAINT };
  };

  const textRunOf = (node: Element): string =>
    [...node.childNodes]
      .flatMap((child) => (child.nodeType === 3 ? [child.textContent ?? ''] : []))
      .join('')
      .trim();

  // A text parent with tspan children owns no direct ink. Measure each
  // actual text run once, including non-default SVG fill and alpha.
  const measureLabels = (chart: Element, key: string, ctx: ChartPaintContext): MatrixChartPaint[] =>
    [...chart.querySelectorAll('text, tspan')].flatMap((node, index) => {
      const text = textRunOf(node);
      return text ? [paintSample(node, `${key}/label:${index}`, text, ctx)] : [];
    });

  const screenLargestScale = (ctm: DOMMatrix | null | undefined): number => {
    if (!ctm) {
      return Number.NaN;
    }
    const squareSum = ctm.a ** 2 + ctm.b ** 2 + ctm.c ** 2 + ctm.d ** 2;
    const determinant = ctm.a * ctm.d - ctm.b * ctm.c;
    // Largest singular scale bounds stroke expansion under the complete
    // screen transform, including skew and nonuniform ancestor scaling.
    return Math.sqrt((squareSum + Math.sqrt(Math.max(0, squareSum ** 2 - 4 * determinant ** 2))) / 2);
  };

  const isThinStroke = (drawable: Element): boolean => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: the selector yields SVG drawing elements; the optional call tolerates the ones (image, foreignObject, use) that lack getScreenCTM in this DOM
    const ctm = (drawable as SVGGraphicsElement).getScreenCTM?.();
    const width = toFloat(getComputedStyle(drawable).strokeWidth) * screenLargestScale(ctm);
    return Number.isFinite(width) && width <= 1 && width > 0;
  };

  const isThinFlatLine = (drawable: Element, item: MatrixChartPaint): boolean => {
    const rect = drawable.getBoundingClientRect();
    const flat = rect.width === 0 || rect.height === 0;
    return drawable.tagName.toLowerCase() === 'line' && flat && !item.unmeasurable && isThinStroke(drawable);
  };

  const thinChromeKind = (drawable: Element, item: MatrixChartPaint): 'axis' | 'grid' | undefined => {
    const chrome = dataOf(drawable).mpoChartChrome;
    if (chrome !== 'axis' && chrome !== 'grid') {
      return undefined;
    }
    return isThinFlatLine(drawable, item) ? chrome : undefined;
  };

  /** Files one painted drawable outside the mark/text channels as chrome or unaccounted paint. */
  const placeDrawable = (
    drawable: Element,
    paintKey: string,
    ctx: ChartPaintContext,
  ): { bucket: 'chrome' | 'unaccounted'; item: MatrixChartPaint } | undefined => {
    if (dataOf(drawable).mpoChartMark !== undefined) {
      return undefined;
    }
    const item = paintSample(drawable, paintKey, `unaccounted ${drawable.tagName.toLowerCase()}`, ctx);
    // Transparent hit targets and definition geometry contribute no paint.
    if (item.unmeasurable === 'no-paint') {
      return undefined;
    }
    const chromeKind = thinChromeKind(drawable, item);
    return chromeKind
      ? { bucket: 'chrome', item: { ...item, label: `${chromeKind} line` } }
      : { bucket: 'unaccounted', item: { ...item, unmeasurable: UNSUPPORTED_PAINT } };
  };

  const classifyDrawables = (chart: Element, key: string, ctx: ChartPaintContext) => {
    const buckets: Record<'chrome' | 'unaccounted', MatrixChartPaint[]> = { chrome: [], unaccounted: [] };
    for (const [index, drawable] of [...chart.querySelectorAll(CHART_DRAWABLES)].entries()) {
      const placed = placeDrawable(drawable, `${key}/drawable:${index}`, ctx);
      if (placed) {
        buckets[placed.bucket].push(placed.item);
      }
    }
    return buckets;
  };

  // A bar path that declares its box (value-end rounding) paints inside that box just as a rect does.
  const isBarBox = (mark: Element): boolean =>
    mark.tagName.toLowerCase() === 'rect' ||
    (mark.tagName.toLowerCase() === 'path' && dataOf(mark).mpoChartBar !== undefined);

  const barsAreSeparable = (marks: Element[], sample: MatrixChartSample): boolean =>
    sample.kind === 'bar' &&
    marks.length > 0 &&
    marks.every(
      (mark, index) => isBarBox(mark) && getComputedStyle(mark).stroke === NONE && !sample.marks[index].unmeasurable,
    );

  const boxGapPx = (a: DOMRect, b: DOMRect): number => {
    const dx = Math.max(0, a.left - b.right, b.left - a.right);
    const dy = Math.max(0, a.top - b.bottom, b.top - a.bottom);
    return Math.hypot(dx, dy) * window.devicePixelRatio;
  };

  // AABB distance is a conservative lower bound on actual fill distance.
  // All pairs, not only neighbors, must have the physical-pixel gap.
  const minimumBoxGapPx = (marks: Element[]): number => {
    const bounds = marks.map((mark) => mark.getBoundingClientRect());
    let minimum = Infinity;
    for (const [i, a] of bounds.entries()) {
      for (const b of bounds.slice(i + 1)) {
        minimum = Math.min(minimum, boxGapPx(a, b));
      }
    }
    return minimum;
  };

  const applyBarSeparation = (marks: Element[], sample: MatrixChartSample): void => {
    if (!barsAreSeparable(marks, sample)) {
      return;
    }
    const minimum = minimumBoxGapPx(marks);
    sample.separation.method = 'rect-bounds';
    // With one mark there is no adjacent boundary to separate.
    sample.separation.minimumGapPx = Number.isFinite(minimum) ? minimum : 2;
  };

  // ── Chart datum text ────────────────────────────────────────────────────────

  const datumExpected = (chart: Element): number => {
    const rawCount = dataOf(chart).mpoChartDatumCount;
    return rawCount !== undefined && /^\d+$/u.test(rawCount) ? Number(rawCount) : -1;
  };

  const chartDatumRows = (chart: Element): Element[] => {
    const owner = chart.closest('[data-mpo-chart-owner]');
    if (!owner) {
      return [];
    }
    return [...owner.querySelectorAll('[data-mpo-chart-datum-text]')].filter(
      (row) => row.tagName.toLowerCase() !== 'svg' && row.closest('[data-mpo-chart-owner]') === owner,
    );
  };

  const isFilledAndVisible = (node: Element): boolean => visible(node) && (node.textContent?.trim() ?? '') !== '';

  const isCompleteDatumRow = (row: Element, index: number): boolean => {
    const name = row.querySelector('[data-mpo-chart-datum-label]');
    const value = row.querySelector('[data-mpo-chart-datum-value]');
    if (dataOf(row).mpoChartDatumText !== String(index) || name === null || value === null) {
      return false;
    }
    return isFilledAndVisible(name) && isFilledAndVisible(value);
  };

  const datumTextOf = (chart: Element, rows: Element[], complete: Element[]): MatrixChartSample['datumText'] => {
    const expected = datumExpected(chart);
    return {
      viewId: dataOf(chart).mpoChartDataView,
      expectedValues: dataOf(chart).mpoChartDataExpected,
      declared: dataOf(chart).mpoChartDatumText === 'true',
      expected,
      observed: complete.length,
      complete: expected > 0 && rows.length === expected && complete.length === expected,
    };
  };

  const chartOpeningReason = (chart: Element, backdrop: Backdrop): ChartUnmeasurableReason | undefined => {
    if (!visible(chart)) {
      return 'hidden-chart';
    }
    if (!backdrop.resolved) {
      return UNRESOLVED_BACKDROP;
    }
    return chart.querySelector('use') ? 'use-indirection' : undefined;
  };

  const collectChart = (el: Element, key: string): void => {
    const backdrop = effectiveBackground(el);
    const rows = chartDatumRows(el);
    const sample: MatrixChartSample = {
      key,
      kind: dataOf(el).mpoChart ?? '',
      context: accessibleName(el),
      label: (el.getAttribute('aria-label') ?? '').trim(),
      background: backdrop.hex,
      backgroundResolved: backdrop.resolved,
      marks: [],
      labels: [],
      separation: { declared: dataOf(el).mpoChartSeparated === 'true' },
      datumText: datumTextOf(el, rows, rows.filter(isCompleteDatumRow)),
    };
    chartSamples.push(sample);
    const openingReason = chartOpeningReason(el, backdrop);
    if (openingReason) {
      sample.unmeasurable = openingReason;
    }
    const marks = [...el.querySelectorAll('[data-mpo-chart-mark]')];
    const ctx: ChartPaintContext = { backdrop, certified: certifyPieMasks(el, marks, sample) };
    sample.marks.push(...marks.map((mark, index) => measureMark(mark, index, key, ctx)));
    sample.labels.push(...measureLabels(el, key, ctx));
    const { chrome, unaccounted } = classifyDrawables(el, key, ctx);
    sample.chrome = chrome;
    sample.unaccountedPaint = unaccounted;
    applyBarSeparation(marks, sample);
    // Area fill sits behind the series stroke. A DOM ancestor backdrop walk
    // cannot measure that composition, so no clean verdict is invented.
    if (sample.kind === 'area') {
      sample.unmeasurable ??= 'unsupported-overlap';
    }
  };

  const collectSvg = (svg: Element, key: string, cs: CSSStyleDeclaration): void => {
    if (dataOf(svg).mpoChart === undefined) {
      collectIcon(svg, key, cs);
    } else {
      collectChart(svg, key);
    }
  };

  // ── Text ────────────────────────────────────────────────────────────────────

  // Prefer the preview's stable inner root. `#storybook-root` also contains
  // the Tamagui `<Theme>` host, which is present only when a color global
  // is set — capturing there reports a remount as geometry drift.
  const matrixRoot = document.querySelector('#mpo-matrix-root') ?? document.querySelector('[data-mpo-matrix-root]');
  const root =
    matrixRoot ?? document.querySelector('#storybook-root') ?? document.querySelector('#root') ?? document.body;
  const storyRendered = root != null && root.children.length > 0;

  const isTextNode = (child: Node): child is Text =>
    child instanceof Text && (child.textContent ?? '').trim().length > 0;

  /** The Range-measured rect spanning `first` through `last` (default `first`), when it has an area. */
  const textRangeRect = (first: Text, last: Text | undefined): DOMRect | undefined => {
    const range = document.createRange();
    range.setStartBefore(first);
    range.setEndAfter(last ?? first);
    const rect = range.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? rect : undefined;
  };

  // The opaque-ink arithmetic only ever composites translucent ink over white.
  const WHITE: Rgb = [255, 255, 255];

  const textSample = (
    el: Element,
    key: string,
    cs: CSSStyleDeclaration,
    firstText: Text,
    textRect: DOMRect,
  ): MatrixTextSample | undefined => {
    const ink = parseCssColor(cs.color);
    if (effectiveOpacity(el) <= 0.05 || cs.visibility === 'hidden' || !ink) {
      return undefined;
    }
    const backdrop = effectiveBackground(el);
    return {
      key,
      text: (firstText.textContent ?? '').trim().slice(0, 60),
      color: toHex(ink[3] >= 0.999 ? [ink[0], ink[1], ink[2]] : blend(ink, WHITE)),
      background: backdrop.hex,
      backgroundResolved: backdrop.resolved,
      overImage: backdrop.overImage,
      fontSizePx: toFloat(cs.fontSize) || 0,
      fontWeightNum: toFloat(cs.fontWeight) || 400,
      rect: toRect(textRect),
    };
  };

  /**
   * The element's own painted text, if any: the Range-measured rect of its
   * DIRECT text nodes plus the composited ink/backdrop sample. Returns the
   * rect so a boxed element can carry it as `textRect`.
   *
   * Split out of `visit` so a boxless (`display: contents`) wrapper that
   * happens to hold text still contributes its sample — dropping a text
   * measurement would read as a pass.
   */
  const collectText = (el: Element, key: string, cs: CSSStyleDeclaration): MatrixRect | undefined => {
    const directText = [...el.childNodes].filter(isTextNode);
    const [firstText] = directText;
    if (firstText === undefined) {
      return undefined;
    }
    const textRect = textRangeRect(firstText, directText.at(-1));
    if (!textRect) {
      return undefined;
    }
    const sample = textSample(el, key, cs, firstText, textRect);
    if (sample) {
      textSamples.push(sample);
    }
    return toRect(textRect);
  };

  /**
   * The children that actually generate a BOX, hoisting straight through
   * `display: contents`.
   *
   * This is what makes the structural key survive the color axis. Tamagui's
   * `<Theme>` emits a boxless passthrough span when the requested theme is
   * already the active one and a real theme host when it differs, so the
   * number of wrapper spans is a function of the color global itself.
   * Counting them made every colored cell report `+N/-M elements` with ZERO
   * moves — a keying artifact wearing the costume of a geometry failure.
   * Measured on dogfood--settings at scheme:light: 158 nodes at the default
   * color, 151 with `color:blue`, 142 with `color:gray`; hoisting through
   * the boxless wrappers gives 130 in every cell, light and dark, default and
   * bold. Nothing an invariance gate can assert is lost, because an element
   * with no box has no geometry to move.
   */
  const boxedChildren = (el: Element, path: string): Element[] => {
    const out: Element[] = [];
    const counts: Record<string, number> = {};
    for (const child of el.children) {
      const tag = child.tagName.toLowerCase();
      // SVG internals: the <svg> box is geometry enough; paths repaint per theme.
      const svgInternal = child.namespaceURI === 'http://www.w3.org/2000/svg' && tag !== 'svg';
      const cs = getComputedStyle(child);
      if (SKIP_TAGS.has(tag) || svgInternal || cs.display === NONE) {
        continue;
      }
      if (cs.display === 'contents') {
        const index = counts[tag] ?? 0;
        counts[tag] = index + 1;
        collectText(child, `${path}/${tag}:${index}~contents`, cs);
        for (const grandchild of boxedChildren(child, path)) {
          out.push(grandchild);
        }
      } else {
        out.push(child);
      }
    }
    return out;
  };

  const isTopLevelSvg = (svg: Element): boolean => !svg.parentElement?.closest('svg');

  // Children keyed by tag-scoped sibling index so the path is stable when
  // only class names change between theme cells.
  const keyedChildren = (parent: Element, path: string): [string, Element][] => {
    const counts: Record<string, number> = {};
    return boxedChildren(parent, path).map((child) => {
      const childTag = child.tagName.toLowerCase();
      const index = counts[childTag] ?? 0;
      counts[childTag] = index + 1;
      return [path === '' ? `${childTag}:${index}` : `${path}/${childTag}:${index}`, child];
    });
  };

  const visit = (el: Element, path: string): void => {
    const tag = el.tagName.toLowerCase();
    const cs = getComputedStyle(el);
    const props: Record<string, string> = {};
    for (const prop of GEOMETRY_PROPS) {
      props[prop] = cs[prop];
    }
    const entry: MatrixElementGeometry = {
      key: path,
      tag,
      rect: toRect(el.getBoundingClientRect()),
      props,
    };

    // Direct text nodes — the painted text, measured via Range (never the frame).
    const textRect = collectText(el, path, cs);
    if (textRect) {
      entry.textRect = textRect;
    }
    if (tag === 'svg' && isTopLevelSvg(el)) {
      capturedSvgRoots.add(el);
      collectSvg(el, path, cs);
    }

    geometry.push(entry);
    for (const [childPath, child] of keyedChildren(el, path)) {
      visit(child, childPath);
    }
  };

  /**
   * The geometry walk skips display:none subtrees. Those SVGs still need
   * a channel outcome: hidden icons are excluded, hidden charts unverified.
   * @returns the number of top-level SVG roots under `scope`
   */
  const collectUnpaintedSvgs = (scope: Element): number => {
    const svgRoots = [...scope.querySelectorAll('svg')].filter(isTopLevelSvg);
    for (const [index, svg] of svgRoots.entries()) {
      if (!capturedSvgRoots.has(svg)) {
        collectSvg(svg, `unpainted-svg:${index}`, getComputedStyle(svg));
      }
    }
    return svgRoots.length;
  };

  let svgRootCount = 0;
  if (root != null) {
    for (const [childPath, child] of keyedChildren(root, '')) {
      visit(child, childPath);
    }
    svgRootCount = collectUnpaintedSvgs(root);
  }

  /* oxlint-enable unicorn/consistent-function-scoping */
  return { storyRendered, geometry, textSamples, iconSamples, chartSamples, svgRootCount };
};

// ── Node-side comparators (pure, vitest-covered) ─────────────────────────────

const formatRect = (rect: MatrixRect) => `${rect.x},${rect.y} ${rect.w}x${rect.h}`;

const describeRect = (rect: MatrixRect | undefined) => (rect ? formatRect(rect) : '(none)');

const rectDiffers = (a: MatrixRect, b: MatrixRect, epsilon: number) =>
  Math.abs(a.x - b.x) > epsilon ||
  Math.abs(a.y - b.y) > epsilon ||
  Math.abs(a.w - b.w) > epsilon ||
  Math.abs(a.h - b.h) > epsilon;

const textRectMove = (prev: MatrixElementGeometry, curr: MatrixElementGeometry, epsilon: number) => {
  const before = prev.textRect;
  const after = curr.textRect;
  const moved = before && after ? rectDiffers(before, after, epsilon) : Boolean(before) !== Boolean(after);
  return moved
    ? { key: curr.key, property: 'textRect', before: describeRect(before), after: describeRect(after) }
    : undefined;
};

/** Every way `curr` moved relative to `prev`: its rect, its text rect, its geometry props. */
const elementMoves = (prev: MatrixElementGeometry, curr: MatrixElementGeometry, epsilon: number): GeometryMove[] => {
  const rectMove = rectDiffers(prev.rect, curr.rect, epsilon)
    ? [{ key: curr.key, property: 'rect', before: formatRect(prev.rect), after: formatRect(curr.rect) }]
    : [];
  const textMove = textRectMove(prev, curr, epsilon);
  const propMoves = Object.keys(prev.props).flatMap((prop) =>
    prev.props[prop] === curr.props[prop]
      ? []
      : [{ key: curr.key, property: prop, before: prev.props[prop], after: curr.props[prop] ?? '(missing)' }],
  );
  return [...rectMove, ...(textMove ? [textMove] : []), ...propMoves];
};

/**
 * Geometry invariance diff for the THEME axis: every element must keep its
 * rect, its text rect, and every geometry-bearing computed property.
 * `epsilonPx` absorbs sub-pixel raster jitter in rect measurements only —
 * computed properties compare exactly.
 */
export const diffGeometry = (
  before: MatrixSnapshot,
  after: MatrixSnapshot,
  options: { epsilonPx?: number } = {},
): GeometryDiff => {
  const epsilon = options.epsilonPx ?? 0;
  const byKey = new Map(before.geometry.map((g) => [g.key, g]));
  const seen = new Set<string>();
  const moves: GeometryMove[] = [];
  const addedKeys: string[] = [];

  for (const curr of after.geometry) {
    const prev = byKey.get(curr.key);
    if (prev) {
      seen.add(curr.key);
      moves.push(...elementMoves(prev, curr, epsilon));
    } else {
      addedKeys.push(curr.key);
    }
  }

  const removedKeys = before.geometry.flatMap((g) => (seen.has(g.key) ? [] : [g.key]));

  return {
    identical: moves.length === 0 && addedKeys.length === 0 && removedKeys.length === 0,
    removedKeys,
    addedKeys,
    moves,
  };
};

/**
 * The contrast assertion for the matrix (and for downstream repos — call
 * this instead of keeping a local contrast spec): WCAG AA floors from
 * `colorRules`, large text (≥24px, or ≥18.66px at ≥700) takes the 3:1
 * floor, everything else 4.5:1. Samples whose backdrop could not be
 * resolved (gradient/image/never-opaque chain) are counted, never
 * silently dropped.
 */
export const evaluateTextContrast = (samples: MatrixTextSample[]): TextContrastResult => {
  let measured = 0;
  let unmeasurable = 0;
  const violations: TextContrastViolation[] = [];
  for (const sample of samples) {
    if (!sample.backgroundResolved) {
      unmeasurable += 1;
      continue;
    }
    const large = sample.fontSizePx >= 24 || (sample.fontSizePx >= 18.66 && sample.fontWeightNum >= 700);
    const required = large ? minContrastRatio : aaTextContrastRatio;
    // Same arithmetic as assertContrast — one floor, one report.
    try {
      const report = measureContrast({
        foreground: sample.color,
        background: sample.background,
        floor: required,
        label: sample.key,
      });
      measured += 1;
      if (!report.pass) {
        violations.push({
          key: sample.key,
          text: sample.text,
          color: report.foreground,
          background: report.background,
          ratio: report.ratio,
          required: report.floor,
        });
      }
    } catch {
      unmeasurable += 1;
    }
  }
  return { measured, unmeasurable, violations };
};

const REASON_UNRESOLVED_BACKDROP = 'unresolved-backdrop' as const;
const REASON_UNSUPPORTED_PAINT = 'unsupported-paint' as const;

const ICON_EXCLUSION_COUNTERS = {
  'disabled-control': 'excludedDisabled',
  'decorative-standalone': 'excludedDecorative',
  hidden: 'excludedHidden',
} as const satisfies Record<IconExclusion, keyof IconContrastResult>;

const iconUnverifiedReason = (sample: MatrixIconSample): IconUnmeasurableReason | undefined => {
  if (sample.unmeasurable !== undefined) {
    return sample.unmeasurable;
  }
  if (!sample.backgroundResolved) {
    return REASON_UNRESOLVED_BACKDROP;
  }
  return sample.paint === undefined || sample.paint === '' ? 'no-paint' : undefined;
};

const measureIconSample = (sample: MatrixIconSample, result: IconContrastResult): void => {
  const reason = iconUnverifiedReason(sample);
  if (reason !== undefined || sample.paint === undefined) {
    result.unverified.push({ key: sample.key, context: sample.context, reason: reason ?? 'no-paint' });
    return;
  }
  try {
    const contrast = measureContrast({
      foreground: sample.paint,
      background: sample.background,
      floor: minContrastRatio,
      label: sample.key,
    });
    result.measured += 1;
    if (!contrast.pass) {
      result.violations.push({
        key: sample.key,
        context: sample.context,
        paint: contrast.foreground,
        background: contrast.background,
        ratio: contrast.ratio,
        required: contrast.floor,
      });
    }
  } catch {
    result.unverified.push({
      key: sample.key,
      context: sample.context,
      reason: REASON_UNSUPPORTED_PAINT,
    });
  }
};

/** A bounded single-ink SVG assertion. Unsupported compositions stay unverified. */
export const evaluateIconContrast = (samples: MatrixIconSample[]): IconContrastResult => {
  const result: IconContrastResult = {
    ok: true,
    candidates: 0,
    measured: 0,
    violations: [],
    unverified: [],
    excludedDisabled: 0,
    excludedDecorative: 0,
    excludedHidden: 0,
  };
  for (const sample of samples) {
    if (sample.status === 'conveying') {
      result.candidates += 1;
      measureIconSample(sample, result);
    } else {
      result[ICON_EXCLUSION_COUNTERS[sample.status]] += 1;
    }
  }
  result.ok = result.violations.length === 0 && result.unverified.length === 0;
  return result;
};

/** Stable named findings for both absolute cell failures and preset attribution. */
export const iconContrastSignatures = (result: IconContrastResult): string[] => [
  ...result.violations.map(
    (item) =>
      `${item.key} (${item.context}) icon ${item.paint} on ${item.background} = ${item.ratio}:1 (floor ${item.required})`,
  ),
  ...result.unverified.map((item) => `${item.key} (${item.context}) icon UNVERIFIED: ${item.reason}`),
];

const hasText = (value: string | undefined): value is string => value !== undefined && value !== '';

const CHART_KINDS = new Set(['bar', 'pie', 'donut', 'line', 'area']);

const pushUnverified = (
  result: ChartProofResult,
  reason: ChartUnmeasurableReason,
  key: string,
  context: string,
): void => {
  result.unverified.push({ key, context, reason });
};

interface ChartContrastCheck {
  paint: string;
  background: string;
  key: string;
  context: string;
  rule: ChartProofViolation['rule'];
  floor: number;
}

/** @returns false when the pair cannot be measured, true after it was measured (pass or violation) */
const compareChartPaint = (result: ChartProofResult, check: ChartContrastCheck): boolean => {
  const { paint, background, key, context, rule, floor } = check;
  try {
    const measured = measureContrast({ foreground: paint, background, floor, label: key });
    if (!measured.pass) {
      result.violations.push({
        key,
        context,
        rule,
        paint: measured.foreground,
        background: measured.background,
        ratio: measured.ratio,
        required: measured.floor,
      });
    }
    return true;
  } catch {
    pushUnverified(result, REASON_UNSUPPORTED_PAINT, key, context);
    return false;
  }
};

const isMeasuredPaint = (item: MatrixChartPaint): boolean => hasText(item.paint) && item.unmeasurable === undefined;

/** Measures every item against `rule`'s floor. @returns how many were measured */
const measureChartPaints = (
  result: ChartProofResult,
  sample: MatrixChartSample,
  items: MatrixChartPaint[],
  rule: ChartProofViolation['rule'],
  floor: number,
): number => {
  let count = 0;
  for (const item of items) {
    const context = `${sample.context}: ${item.label}`;
    if (item.unmeasurable !== undefined || !hasText(item.paint)) {
      pushUnverified(result, item.unmeasurable ?? 'no-paint', item.key, context);
    } else if (
      compareChartPaint(result, { paint: item.paint, background: item.background, key: item.key, context, rule, floor })
    ) {
      count += 1;
    }
  }
  return count;
};

/** What the sample's own declarations leave unverified before any paint is compared. */
const checkChartDeclarations = (result: ChartProofResult, sample: MatrixChartSample): void => {
  const { key, context, datumText } = sample;
  if (sample.label.trim() === '') {
    result.violations.push({ key, context, rule: 'missing-label' });
  }
  if (sample.unmeasurable !== undefined) {
    pushUnverified(result, sample.unmeasurable, key, context);
  } else if (!sample.backgroundResolved) {
    pushUnverified(result, REASON_UNRESOLVED_BACKDROP, key, context);
  }
  if (sample.marks.length === 0) {
    pushUnverified(result, 'no-marks', key, context);
  }
  for (const item of sample.unaccountedPaint ?? []) {
    pushUnverified(result, REASON_UNSUPPORTED_PAINT, item.key, `${context}: ${item.label}`);
  }
  const datumComplete =
    datumText.declared && datumText.complete && datumText.expected > 0 && datumText.observed === datumText.expected;
  if (!datumComplete) {
    const detail = hasText(datumText.failure) ? `${context}: ${datumText.failure}` : context;
    pushUnverified(result, 'incomplete-datum-text', key, detail);
  }
};

const hasMeasuredGap = (gapPx: number | undefined): boolean =>
  gapPx !== undefined && Number.isFinite(gapPx) && gapPx >= 2;

/** The physical-pixel gap between marks was independently measured and clears the 2px floor. */
const isSeparated = (sample: MatrixChartSample): boolean => {
  const { method, minimumGapPx } = sample.separation;
  const byBounds = sample.kind === 'bar' && method === 'rect-bounds';
  const byArcs = (sample.kind === 'pie' || sample.kind === 'donut') && method === 'eroded-arc';
  return (byBounds || byArcs) && hasMeasuredGap(minimumGapPx);
};

/** Adjacent slices of an unseparated pie must contrast with each other. */
const compareAdjacentMarks = (result: ChartProofResult, sample: MatrixChartSample): void => {
  const { marks } = sample;
  // A two-mark chart has one unordered pair; larger pies also need
  // the cyclic final-to-first boundary.
  const pairCount = marks.length === 2 ? 1 : marks.length;
  for (const [i, first] of marks.slice(0, pairCount).entries()) {
    const second = marks[(i + 1) % marks.length];
    if (hasText(first.paint) && hasText(second.paint) && isMeasuredPaint(first) && isMeasuredPaint(second)) {
      compareChartPaint(result, {
        paint: first.paint,
        background: second.paint,
        key: `${first.key}~${second.key}`,
        context: `${sample.context}: ${first.label} / ${second.label}`,
        rule: 'adjacent-pair',
        floor: minContrastRatio,
      });
    }
  }
};

const checkChartSeparation = (result: ChartProofResult, sample: MatrixChartSample): void => {
  const separated = isSeparated(sample);
  const isPie = sample.kind === 'pie' || sample.kind === 'donut';
  if (!separated && (sample.kind === 'bar' || (isPie && sample.separation.declared))) {
    pushUnverified(result, 'unverified-separation', sample.key, sample.context);
  }
  if (isPie && sample.marks.length > 1 && !separated) {
    compareAdjacentMarks(result, sample);
  }
};

const evaluateChartSample = (result: ChartProofResult, sample: MatrixChartSample): void => {
  if (!CHART_KINDS.has(sample.kind)) {
    pushUnverified(result, 'unknown-kind', sample.key, sample.context);
    return;
  }
  checkChartDeclarations(result, sample);
  result.marksMeasured += measureChartPaints(result, sample, sample.marks, 'mark-backdrop', minContrastRatio);
  result.labelsMeasured += measureChartPaints(result, sample, sample.labels, 'axis-text', aaTextContrastRatio);
  checkChartSeparation(result, sample);
  if (
    !sample.unmeasurable &&
    sample.backgroundResolved &&
    sample.marks.length > 0 &&
    sample.marks.every(isMeasuredPaint)
  ) {
    result.measured += 1;
  }
};

/** Bounded chart proof. Declarations route samples; measured paint decides. */
export const evaluateChartProof = (samples: MatrixChartSample[]): ChartProofResult => {
  const result: ChartProofResult = {
    ok: true,
    candidates: samples.length,
    measured: 0,
    marksMeasured: 0,
    labelsMeasured: 0,
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: Object.create(null) is an empty prototype-free object, valid as an empty Record<string, number> counter map
    byKind: Object.create(null) as Record<string, number>,
    violations: [],
    unverified: [],
  };
  for (const sample of samples) {
    result.byKind[sample.kind] = (result.byKind[sample.kind] ?? 0) + 1;
    evaluateChartSample(result, sample);
  }
  result.ok = result.violations.length === 0 && result.unverified.length === 0;
  return result;
};

const chartViolationDetail = (item: ChartProofViolation): string =>
  item.ratio === undefined ? '' : ` ${item.paint} on ${item.background} = ${item.ratio}:1 (floor ${item.required})`;

export const chartProofSignatures = (result: ChartProofResult): string[] => [
  ...result.violations.map((item) => `${item.key} (${item.context}) chart ${item.rule}${chartViolationDetail(item)}`),
  ...result.unverified.map((item) => `${item.key} (${item.context}) chart UNVERIFIED: ${item.reason}`),
];

/** One matrix cell's no-breakage inputs (preset axis). */
export interface NoBreakageInput {
  storyRendered: boolean;
  /** Off-scale violation count from `runConstraintAudit` in this cell. */
  offScaleViolations: number;
  /** Off-scale count in the same story+scheme at the DEFAULT preset. */
  baselineOffScaleViolations: number;
  /**
   * Per-violation signatures in this cell — see {@link auditSignatures}. A
   * gate that reports "32 violations where the default cell had 31" names
   * nothing a person can go and fix; with these it names the elements.
   */
  offScaleSignatures?: string[];
  /** The same signatures in the DEFAULT-preset cell. */
  baselineOffScaleSignatures?: string[];
  /** Contrast result of this cell. */
  contrast: TextContrastResult;
  /** Contrast violation count in the same story+scheme at the DEFAULT preset. */
  baselineContrastViolations: number;
  /** The DEFAULT-preset cell's contrast result, for naming the new misses. */
  baselineContrast?: TextContrastResult;
  /**
   * Supply both for icon attribution. Existing text-only callers may omit both;
   * their verdict does not assert icon contrast. The matrix runner supplies both.
   */
  icons?: IconContrastResult;
  baselineIcons?: IconContrastResult;
  charts?: ChartProofResult;
  baselineCharts?: ChartProofResult;
}

/**
 * Flattens a `runConstraintAudit` report into one signature per violation,
 * `"<element label> :: <violation>"`, so two cells can be compared by what
 * broke rather than by how many things broke.
 */
export const auditSignatures = (violations: { key?: string; label: string; violations: string[] }[]): string[] => {
  const out: string[] = [];
  for (const element of violations) {
    for (const violation of element.violations) {
      const keyPrefix = hasText(element.key) ? `[${element.key}] ` : '';
      out.push(`${keyPrefix}${element.label} :: ${violation}`);
    }
  }
  return out;
};

/** Multiset difference: entries in `after` beyond what `before` already had. */
const newEntries = (before: string[], after: string[]): string[] => {
  const remaining = new Map<string, number>();
  for (const entry of before) {
    remaining.set(entry, (remaining.get(entry) ?? 0) + 1);
  }
  const added: string[] = [];
  for (const entry of after) {
    const count = remaining.get(entry) ?? 0;
    if (count > 0) {
      remaining.set(entry, count - 1);
    } else {
      added.push(entry);
    }
  }
  return added;
};

const namedList = (entries: string[], limit = 6): string => {
  if (entries.length === 0) {
    return '';
  }
  const shown = entries.slice(0, limit).join('; ');
  return entries.length > limit ? ` — new: ${shown}; … ${entries.length - limit} more` : ` — new: ${shown}`;
};

const textViolationSignature = (violation: TextContrastViolation) =>
  `${violation.key} "${violation.text}" ${violation.color} on ${violation.background} = ` +
  `${violation.ratio}:1 (floor ${violation.required})`;

export interface NoBreakageResult {
  ok: boolean;
  failures: string[];
}

const structuralFailure = (input: NoBreakageInput): string | undefined => {
  const added =
    input.offScaleSignatures && input.baselineOffScaleSignatures
      ? newEntries(input.baselineOffScaleSignatures, input.offScaleSignatures)
      : [];
  if (added.length === 0 && input.offScaleViolations <= input.baselineOffScaleViolations) {
    return undefined;
  }
  return (
    `constraint audit: ${input.offScaleViolations} off-scale violations ` +
    `(default cell has ${input.baselineOffScaleViolations})${namedList(added)}`
  );
};

const contrastFailure = (input: NoBreakageInput): string | undefined => {
  const added = input.baselineContrast
    ? newEntries(
        input.baselineContrast.violations.map(textViolationSignature),
        input.contrast.violations.map(textViolationSignature),
      )
    : [];
  if (added.length === 0 && input.contrast.violations.length <= input.baselineContrastViolations) {
    return undefined;
  }
  return (
    `text contrast: ${input.contrast.violations.length} below-floor text nodes ` +
    `(default cell has ${input.baselineContrastViolations})${namedList(added)}`
  );
};

// Compare actual identities, including a replacement miss at equal counts.
// Every cell also receives the absolute icons.ok gate in the matrix runner.
const iconFailure = ({ icons, baselineIcons }: NoBreakageInput): string | undefined => {
  if ((icons === undefined) !== (baselineIcons === undefined)) {
    return 'icon contrast: icons and baselineIcons must be supplied together';
  }
  if (!icons || !baselineIcons) {
    return undefined;
  }
  const added = newEntries(iconContrastSignatures(baselineIcons), iconContrastSignatures(icons));
  return added.length > 0 ? `icon contrast: ${added.length} new findings${namedList(added)}` : undefined;
};

const chartFailure = ({ charts, baselineCharts }: NoBreakageInput): string | undefined => {
  if ((charts === undefined) !== (baselineCharts === undefined)) {
    return 'chart proof: charts and baselineCharts must be supplied together';
  }
  if (!charts || !baselineCharts) {
    return undefined;
  }
  const added = newEntries(chartProofSignatures(baselineCharts), chartProofSignatures(charts));
  return added.length > 0 ? `chart proof: ${added.length} new findings${namedList(added)}` : undefined;
};

/**
 * NO-BREAKAGE evaluation for the preset axis. Geometry equality is
 * deliberately NOT part of this: presets are expected to move pixels.
 * Breakage means: the story failed to render, structural values fell off
 * the knob scales beyond the default cell's standing debt, or text ink
 * lost contrast the default cell still had.
 */
export const evaluateNoBreakage = (input: NoBreakageInput): NoBreakageResult => {
  const failures = [
    input.storyRendered ? undefined : 'story did not render (empty story root)',
    structuralFailure(input),
    contrastFailure(input),
    iconFailure(input),
    chartFailure(input),
  ].filter((failure): failure is string => failure !== undefined);
  return { ok: failures.length === 0, failures };
};
