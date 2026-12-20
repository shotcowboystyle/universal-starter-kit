/**
 * Constraint Audit System
 *
 * Audits the rendered DOM to verify all structural CSS values land on valid
 * Tamagui token steps defined by the knob system. Off-scale values indicate
 * styles that bypassed the constraint system.
 *
 * Token values are from @tamagui/themes v5 + resolveKnobs.ts mappings.
 * Run this in-browser via Playwright's page.evaluate(runConstraintAudit).
 */

// ── Types ─────────────────────────────────────────────────────────────────────

export interface PropertyAudit {
  value: number;
  unit: string;
  knob: string;
  offScale: boolean;
}

export interface TextPropertyAudit {
  value: string;
  knob: string;
  offScale: boolean;
}

type CornerProp = 'borderTopLeftRadius' | 'borderTopRightRadius' | 'borderBottomRightRadius' | 'borderBottomLeftRadius';

export interface ElementAudit {
  /** Human-readable element descriptor */
  label: string;
  /** Stable DOM position within the audited surface, distinct for sibling controls. */
  key?: string;
  /** Tag name */
  tag: string;
  /** id attribute if present */
  id: string;
  /** Non-hash class names (for readability) */
  classes: string[];
  /** Audited properties (only populated when value is non-default/non-zero) */
  borderRadius?: PropertyAudit;
  borderTopLeftRadius?: PropertyAudit;
  borderTopRightRadius?: PropertyAudit;
  borderBottomRightRadius?: PropertyAudit;
  borderBottomLeftRadius?: PropertyAudit;
  borderWidth?: PropertyAudit;
  gap?: PropertyAudit;
  rowGap?: PropertyAudit;
  columnGap?: PropertyAudit;
  paddingTop?: PropertyAudit;
  paddingRight?: PropertyAudit;
  paddingBottom?: PropertyAudit;
  paddingLeft?: PropertyAudit;
  fontWeight?: PropertyAudit;
  fontFamily?: TextPropertyAudit;
  /** Inline color bypasses (hardcoded color/backgroundColor not from theme) */
  inlineColor?: TextPropertyAudit;
  /** Violations found on this element */
  violations: string[];
}

export interface AuditSummary {
  totalElements: number;
  auditedElements: number;
  totalViolations: number;
  byProperty: {
    borderRadius: number;
    borderWidth: number;
    gap: number;
    padding: number;
    fontWeight: number;
    fontFamily: number;
    inlineColor: number;
  };
}

export interface AuditReport {
  url: string;
  timestamp: string;
  preset: string;
  scheme: string;
  summary: AuditSummary;
  violations: ElementAudit[];
  /** All audited elements (including compliant ones) */
  elements: ElementAudit[];
}

// ── Token scale definitions ───────────────────────────────────────────────────
// These match @tamagui/themes v5 tokens + resolveKnobs.ts mapping tables.
// runConstraintAudit carries its own copy of every scale because it must be self-contained.

/** Knob stop name → pixel value. */
type KnobScale = Record<string, number>;

/** Space token values: token key → px (from @tamagui/themes v5 space tokens) */
const SPACE_TOKENS = {
  0: 0,
  0.25: 0.5,
  0.5: 1,
  0.75: 1.5,
  1: 2,
  1.5: 4,
  2: 7,
  2.5: 10,
  3: 13,
  3.5: 16,
  4: 18,
  4.5: 21,
  5: 24,
  6: 32,
  7: 39,
  8: 46,
} satisfies Record<number, number>;

/**
 * Gap (inner spacing) knob → pixel value (7px, 18px, 24px)
 * Source: gapMap in resolveKnobs.ts ($2, $4, $5 space tokens)
 */
export const GAP_KNOB = {
  small: SPACE_TOKENS[2],
  medium: SPACE_TOKENS[4],
  large: SPACE_TOKENS[5],
} satisfies KnobScale;

/**
 * Gap large (gapLg) knob → pixel value (13px, 24px, 32px)
 * Source: gapLgMap in resolveKnobs.ts ($3, $5, $6 space tokens)
 */
export const GAP_LG_KNOB = {
  small: SPACE_TOKENS[3],
  medium: SPACE_TOKENS[5],
  large: SPACE_TOKENS[6],
} satisfies KnobScale;

/** A hardcoded inline color that bypasses theme tokens. */
interface InlineColorBypass {
  property: string;
  value: string;
}

/** Primary font family audit verdict. */
interface FontFamilyVerdict {
  knob: string;
  offScale: boolean;
}

// ── Audit shapes (types only, erased before serialization) ───────────────────

/** Properties recorded as a PropertyAudit on an element. */
type AuditedProp =
  | 'borderRadius'
  | 'borderWidth'
  | 'rowGap'
  | 'columnGap'
  | 'paddingTop'
  | 'paddingRight'
  | 'paddingBottom'
  | 'paddingLeft';

/** What `data-constraint-container` declares about an element's cap. */
interface ContainerInfo {
  name: string | undefined;
  ownsInset: boolean;
  stackedRow: boolean;
  ownInset: boolean;
  capContainer: boolean;
}

/** The four measured padding sides of a capped container. */
interface Insets {
  measured: (number | null)[];
  values: number[];
  complete: boolean;
}

/** Everything the owned-inset check needs beyond the element itself. */
interface InsetContext {
  name: string | undefined;
  spaceKnob: string;
  insets: Insets;
  inset: number | undefined;
}

/** Everything the per-corner cap check needs beyond the corner itself. */
interface CornerContext {
  container: ContainerInfo;
  stackPosition: string;
  stackOuter: ReadonlySet<CornerProp> | undefined;
  cap: number | undefined;
  cornerKnob: string;
}

/** The verdict for one font-weight measurement. */
interface WeightVerdict {
  knob: string;
  offScale: boolean;
  /** What the violation message says the weight should match. */
  expectation: string;
}

// ── Core audit function ───────────────────────────────────────────────────────

/**
 * Runs the constraint audit in the browser.
 *
 * This function is completely self-contained — no imports or external refs.
 * Pass it directly to Playwright's page.evaluate():
 *
 *   const report = await page.evaluate(runConstraintAudit);
 *
 * Returns an AuditReport object describing all structural CSS violations.
 */
export const runConstraintAudit = (rootSelector?: string): AuditReport => {
  /* oxlint-disable unicorn/consistent-function-scoping -- page.evaluate serializes this function alone, so every helper must live inside it */
  // parseFloat tolerates unit suffixes ('9px', '0.5'); Number() would turn those into NaN.
  const toFloat = Number.parseFloat;
  // A corner radius axis the audit can compare as px.
  const PX_AXIS = /^\d+(?:\.\d+)?(?:px)?$/u;
  const WHITESPACE = /\s+/u;
  const CORNERS = [
    'borderTopLeftRadius',
    'borderTopRightRadius',
    'borderBottomRightRadius',
    'borderBottomLeftRadius',
  ] as const;
  const PADDING_SIDES = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const;
  // A row in a vertical stack caps its OUTER corners and squares
  // the inner ones, so the cap applies per corner by position.
  const OUTER_CORNERS = {
    only: new Set<CornerProp>(CORNERS),
    first: new Set<CornerProp>(['borderTopLeftRadius', 'borderTopRightRadius']),
    middle: new Set<CornerProp>(),
    last: new Set<CornerProp>(['borderBottomRightRadius', 'borderBottomLeftRadius']),
  } satisfies Record<string, Set<CornerProp>>;

  // Own-property lookup by an arbitrary knob name read from the DOM.
  const lookup = <T>(table: Record<string, T>, name: string): T | undefined =>
    Object.hasOwn(table, name) ? table[name] : undefined;
  // dataset exists on HTMLElement and SVGElement; no other node kind in a surface carries data attributes.
  const dataOf = (el: Element): DOMStringMap =>
    el instanceof HTMLElement || el instanceof SVGElement ? el.dataset : {};

  /** The shorthand `borderRadius` reports the top-left corner, off-scale when any corner is. */
  const rollUpCornerRadius = (entry: ElementAudit) => {
    const topLeft = entry.borderTopLeftRadius;
    if (topLeft !== undefined) {
      entry.borderRadius = { ...topLeft, offScale: CORNERS.some((prop) => entry[prop]?.offScale) };
    }
  };

  // ── Inline token definitions (must be self-contained for page.evaluate) ──

  const _BORDER_RADIUS_KNOB = {
    none: 0,
    small: 5,
    medium: 9,
    large: 16,
    full: 50,
  } satisfies KnobScale;
  const _OUTER_RADIUS_KNOB = {
    none: 0,
    small: 5,
    medium: 7,
    large: 9,
    full: 10,
  } satisfies KnobScale;
  const _BORDER_WIDTH_KNOB = {
    none: 0,
    small: 0.5,
    medium: 1,
    large: 2,
  } satisfies KnobScale;
  const _GAP_KNOB = {
    small: 7,
    medium: 18,
    large: 24,
  } satisfies KnobScale;
  const _GAP_LG_KNOB = {
    small: 13,
    medium: 24,
    large: 32,
  } satisfies KnobScale;
  const _PANEL_PADDING_KNOB = {
    small: 13,
    medium: 18,
    large: 32,
  } satisfies KnobScale;
  const _FONT_WEIGHT_KNOB = {
    // Inter body default weight
    light: 300,
    regular: 400,
    bold: 700,
  } satisfies KnobScale;

  const _VALID_RADIUS = new Set([
    ...Object.values(_BORDER_RADIUS_KNOB),
    ...Object.values(_OUTER_RADIUS_KNOB),
    // Tamagui pill radius (Switch, RadioGroup.Item)
    1000,
    // Tamagui circular button radius (Button circular variant)
    100_000,
  ]);
  const _VALID_BORDER_WIDTH = new Set(Object.values(_BORDER_WIDTH_KNOB));
  const _VALID_GAP = new Set([
    0,
    // $space.1 Tamagui space token
    2,
    // Tamagui InputContainerFrame size-proportional gap
    3.9,
    // $size['0'].5 sub-token used by Tamagui button internals
    4,
    // $size['1']
    5,
    // $size['2']
    9,
    ...Object.values(_GAP_KNOB),
    ...Object.values(_GAP_LG_KNOB),
  ]);
  const _VALID_PADDING = new Set([
    0,
    // $space.1 Tamagui space token
    2,
    // $size['1'].5 sub-token (button padding at $size['2'])
    7,
    ...Object.values(_PANEL_PADDING_KNOB),
  ]);
  const _VALID_FONT_WEIGHT = new Set(Object.values(_FONT_WEIGHT_KNOB));

  const _FONT_FAMILY_KNOB = {
    inter: 'sans-serif ($body/$heading)',
    georgia: 'serif',
    monospace: 'mono',
    'roboto slab': 'slab',
    rockwell: 'slab (fallback)',
    nunito: 'rounded',
    'varela round': 'rounded (fallback)',
    'roboto condensed': 'condensed',
    'arial narrow': 'condensed (fallback)',
    'dancing script': 'cursive',
    pacifico: 'cursive (fallback)',
    caveat: 'handwriting',
    'patrick hand': 'handwriting (fallback)',
    silkscreen: 'pixel',
    'press start 2p': 'pixel (fallback)',
    unifrakturcook: 'blackletter',
    fraktur: 'blackletter (fallback)',
    futura: 'geometric',
    poppins: 'geometric (fallback)',
    'century gothic': 'geometric (fallback)',
  } satisfies Record<string, string>;

  const _SYSTEM_FONTS = new Set([
    '-apple-system',
    'system-ui',
    'blinkmacsystemfont',
    'segoe ui',
    'roboto',
    'helvetica',
    'arial',
    'sans-serif',
    'serif',
    'cursive',
    'comic sans ms',
    'courier new',
    'times new roman',
    'times',
  ]);

  // Tamagui radii that no knob stop produces.
  const _RADIUS_TOKEN_NAMES = new Map([
    [1000, 'pill'],
    [100_000, 'circular'],
  ]);
  // Tamagui space/size sub-tokens used internally by components
  const _GAP_TOKEN_NAMES = new Map([
    [0, 'none'],
    [2, 'space-token(2px)'],
    [4, 'size-token(4px)'],
    [5, 'size-token(5px)'],
    [9, 'size-token(9px)'],
  ]);
  const _PADDING_TOKEN_NAMES = new Map([
    [0, 'none'],
    [2, 'space-token(2px)'],
    [7, 'size-token(7px)'],
  ]);

  // ── Reverse-map helpers (inline) ──────────────────────────────────────────

  /** The first stop of `table` that lands on `px`, named with `suffix`. */
  const knobName = (table: KnobScale, px: number, suffix = ''): string | undefined => {
    const hit = Object.entries(table).find(([, value]) => value === px);
    return hit === undefined ? undefined : `${hit[0]}${suffix}`;
  };

  const _reverseRadius = (px: number): string =>
    _RADIUS_TOKEN_NAMES.get(px) ??
    knobName(_BORDER_RADIUS_KNOB, px) ??
    knobName(_OUTER_RADIUS_KNOB, px, ' (outer)') ??
    'off-scale';

  const _reverseBorderWidth = (px: number): string => knobName(_BORDER_WIDTH_KNOB, px) ?? 'off-scale';

  // Tamagui InputContainerFrame size-proportional gap
  const inputInternalGapName = (px: number): string =>
    Math.abs(px - 3.9) < 0.005 ? 'input-internal(3.9px)' : 'off-scale';

  const _reverseGap = (px: number): string =>
    _GAP_TOKEN_NAMES.get(px) ??
    knobName(_GAP_KNOB, px) ??
    knobName(_GAP_LG_KNOB, px, ' (lg)') ??
    inputInternalGapName(px);

  const _reversePadding = (px: number): string =>
    _PADDING_TOKEN_NAMES.get(px) ?? knobName(_PANEL_PADDING_KNOB, px) ?? 'off-scale';

  const _reverseFontWeight = (w: number): string => knobName(_FONT_WEIGHT_KNOB, w) ?? 'off-scale';

  const firstFontFamily = (computed: string): string =>
    computed
      .split(',')[0]
      .trim()
      .replaceAll(/^['"]|['"]$/gu, '')
      .toLowerCase();

  const isNamedKnob = (knob: string | undefined): knob is string => knob !== undefined && knob !== '';

  const _systemFontVerdict = (first: string): FontFamilyVerdict =>
    _SYSTEM_FONTS.has(first) ? { knob: `system (${first})`, offScale: false } : { knob: 'off-scale', offScale: true };

  const _reverseFontFamily = (computed: string): FontFamilyVerdict => {
    const first = firstFontFamily(computed);
    if (!first) {
      return { knob: 'empty', offScale: true };
    }
    const knob = lookup(_FONT_FAMILY_KNOB, first);
    return isNamedKnob(knob) ? { knob, offScale: false } : _systemFontVerdict(first);
  };

  /** An inline color value that leaves the choice to the theme. */
  const isThemedColor = (value: string): boolean =>
    ['', 'inherit', 'transparent', 'currentColor'].includes(value) || value.startsWith('var(');

  /**
   * Check inline style for hardcoded color values that bypass theme tokens.
   * Returns the offending property and value, or null if clean.
   */
  const _checkInlineColors = (el: Element): InlineColorBypass | null => {
    if (!(el instanceof HTMLElement || el instanceof SVGElement)) {
      return null;
    }
    const property = (['color', 'backgroundColor', 'borderColor'] as const).find(
      (prop) => !isThemedColor(el.style[prop]),
    );
    return property === undefined ? null : { property, value: el.style[property] };
  };

  // ── Helper: parse a single px value from computed style ──────────────────

  const parsePx = (raw: string): number | null => {
    if (['', 'normal', 'auto'].includes(raw)) {
      return null;
    }
    // Handle "9px 9px 9px 9px" form — take first value; parseFloat tolerates the 'px' suffix.
    const n = toFloat(raw.split(' ')[0]);
    // round to 2 decimal places
    return Number.isNaN(n) ? null : Math.round(n * 100) / 100;
  };

  // ── Helper: check if border-radius is percentage-based ────────────────────

  // getComputedStyle resolves percentages to px, so check inline style
  // or CSS text for percentages. This is a best-effort check.
  const isPercentageBorderRadius = (el: Element): boolean =>
    (el instanceof HTMLElement || el instanceof SVGElement) && el.style.borderRadius.includes('%');

  // ── Helper: build a human-readable element label ──────────────────────────

  // Labels are part of the no-breakage signature, so nothing a knob or a
  // render order writes may reach them: React useId ids renumber per mount,
  // and Tamagui atomic classes (always `_`-prefixed) spell resolved values.
  const GENERATED_ID = /^(?:_r_[0-9a-z]+_|:r[0-9a-z]+:|«r[0-9a-z]+»)$/u;

  const labelClasses = (el: Element): string =>
    [...el.classList]
      .filter((c) => c.length > 3 && !c.startsWith('_') && !/^[_a-z0-9]{1,8}-/u.test(c) && !/^\d/u.test(c))
      .slice(0, 3)
      .join('.');

  const bracketed = (name: string, value: string | null | undefined): string =>
    (value ?? '') === '' ? '' : `[${name}=${value}]`;

  const elementLabel = (el: Element): string => {
    const id = el.id !== '' && !GENERATED_ID.test(el.id) ? `#${el.id}` : '';
    const classes = labelClasses(el);
    const cls = classes === '' ? '' : `.${classes}`;
    const role = bracketed('role', el.getAttribute('role'));
    return `${el.tagName.toLowerCase()}${id}${cls}${role}${bracketed('data-testid', dataOf(el).testid)}`;
  };

  const elementKey = (el: Element, scope: Element | Document): string => {
    const path: string[] = [];
    for (let node: Element | null = el; node; node = node.parentElement) {
      const siblings = node.parentElement
        ? [...node.parentElement.children].filter((sibling) => sibling.tagName === node.tagName)
        : [node];
      path.unshift(`${node.tagName.toLowerCase()}:nth-of-type(${siblings.indexOf(node) + 1})`);
      if (node === scope) {
        break;
      }
    }
    return path.join(' > ');
  };

  /** Whether `node`'s own style keeps the element it paints for from showing. */
  const blocksPaint = (node: Element, isAncestor: boolean): boolean => {
    const style = getComputedStyle(node);
    return (
      style.display === 'none' || (isAncestor && style.contentVisibility === 'hidden') || toFloat(style.opacity) === 0
    );
  };

  const isPainted = (el: Element): boolean => {
    const { visibility } = getComputedStyle(el);
    // Visibility can be restored by a child, unlike display or opacity.
    if (visibility === 'hidden' || visibility === 'collapse') {
      return false;
    }
    for (let node: Element | null = el; node; node = node.parentElement) {
      if (blocksPaint(node, node !== el)) {
        return false;
      }
    }
    return true;
  };

  // ── Helper: audit a single numeric property ───────────────────────────────

  /** Records `value` on `entry[prop]` and flags it when it is off the token set. @returns whether it was recorded */
  const auditProp = (
    entry: ElementAudit,
    prop: AuditedProp,
    value: number | null,
    validSet: Set<number>,
    reverseFn: (v: number) => string,
  ): boolean => {
    if (value === null || value <= 0) {
      return false;
    }
    const offScale = !validSet.has(value);
    if (offScale) {
      entry.violations.push(`${prop}: ${value}px is off-scale (no matching token)`);
    }
    entry[prop] = { value, unit: 'px', knob: reverseFn(value), offScale };
    return true;
  };

  // ── Read active preset and scheme from DOM ────────────────────────────────

  const readPreset = (): string => {
    const root = document.documentElement;
    // Try data attributes set by ThemeProvider
    return (
      root.dataset.preset ??
      document.cookie
        .split('; ')
        .find((c) => c.startsWith('mp.preset='))
        ?.split('=')[1] ??
      'unknown'
    );
  };

  const readScheme = (): string => {
    const root = document.documentElement;
    if (root.classList.contains('t_dark')) {
      return 'dark';
    }
    if (root.classList.contains('t_light')) {
      return 'light';
    }
    return root.style.colorScheme || 'unknown';
  };

  // ── Element selection ─────────────────────────────────────────────────────

  // Query all block/interactive elements. Skip purely semantic/structural ones.
  const SKIP_TAGS = new Set([
    'script',
    'style',
    'link',
    'meta',
    'head',
    'html',
    'title',
    'noscript',
    'br',
    'hr',
    'col',
    'colgroup',
    'caption',
    'source',
    'track',
    'wbr',
    'area',
    'map',
    'param',
    'embed',
    'object',
    'base',
    'canvas',
    'audio',
    'video',
    'picture',
    'figure',
  ]);

  // Third-party devtools root containers — skip their entire subtree
  const DEVTOOLS_SELECTORS = ['#tanstack_devtools', '[data-testid=tanstack_devtools]'];
  const devtoolsRoots = DEVTOOLS_SELECTORS.flatMap((s) => [...document.querySelectorAll(s)]);

  const scope = rootSelector === undefined || rootSelector === '' ? document : document.querySelector(rootSelector);
  if (!scope) {
    throw new Error(`Constraint audit scope not found: ${rootSelector}`);
  }

  /** Tags with nothing to audit, and SVG internals (only the <svg> itself is audited). */
  const isStructural = (el: Element): boolean => {
    const tag = el.tagName.toLowerCase();
    return SKIP_TAGS.has(tag) || (el.namespaceURI === 'http://www.w3.org/2000/svg' && tag !== 'svg');
  };

  const allElements = [...(scope instanceof Element ? [scope] : []), ...scope.querySelectorAll('*')];
  const candidates = allElements.filter(
    // A hidden error panel can carry arbitrary framework styles without painting.
    (el) => !isStructural(el) && isPainted(el) && !devtoolsRoots.some((root) => root.contains(el)),
  );

  // ── Corners ───────────────────────────────────────────────────────────────

  /**
   * Axiom 1: only a declared padded container owns the cap.
   * Provenance is declarative; every corner is still measured, and so is the
   * inset of the containers whose own padding IS the panelPadding knob.
   */
  const describeContainer = (el: Element, entry: ElementAudit): ContainerInfo => {
    const name = dataOf(el).constraintContainer;
    const stackedRow = name === 'StackedRow';
    // A container padded with a fixed token rather than the panelPadding knob
    // caps at the padding it actually has.
    const ownInset = name === 'OwnInset';
    const fixedCapContainer = name === 'PageSection' || name === 'TextArea' || stackedRow || ownInset;
    const capContainer = name === 'Card' ? ['content', 'elevated'].includes(dataOf(el).tier ?? '') : fixedCapContainer;
    if (name !== undefined && name !== 'Card' && !capContainer) {
      entry.violations.push(`data-constraint-container: "${name}" is not a container the cap audit knows`);
    }
    return { name, ownsInset: name === 'Card' || name === 'PageSection', stackedRow, ownInset, capContainer };
  };

  const measureInsets = (style: CSSStyleDeclaration): Insets => {
    const measured = PADDING_SIDES.map((prop) => parsePx(style[prop]));
    const values = measured.filter((v): v is number => v !== null);
    return { measured, values, complete: values.length === measured.length };
  };

  const resolveInset = (container: ContainerInfo, spaceKnob: string, insets: Insets): number | undefined => {
    if (!container.ownInset) {
      return lookup(_PANEL_PADDING_KNOB, spaceKnob);
    }
    return insets.complete ? Math.min(...insets.values) : undefined;
  };

  const auditOwnedInsets = (entry: ElementAudit, style: CSSStyleDeclaration, ctx: InsetContext) => {
    const knob = `${ctx.name} panelPadding:${ctx.spaceKnob}`;
    for (const [index, prop] of PADDING_SIDES.entries()) {
      const value = ctx.insets.measured[index];
      const offScale = ctx.inset === undefined || value !== ctx.inset;
      entry[prop] = { value: value ?? 0, unit: 'px', knob, offScale };
      if (offScale) {
        entry.violations.push(`${prop}: ${style[prop]} does not match ${knob} (${ctx.inset ?? 'unknown'}px)`);
      }
    }
  };

  /** The px every corner of a capped container must land on, when it can be known. */
  const resolveCap = (
    container: ContainerInfo,
    radiusStop: number | undefined,
    inset: number | undefined,
    insets: Insets,
    stackOuter: ReadonlySet<CornerProp> | undefined,
  ): number | undefined => {
    const capUnknown = (container.stackedRow && !stackOuter) || (container.ownsInset && !insets.complete);
    if (radiusStop === undefined || inset === undefined || capUnknown) {
      return undefined;
    }
    return Math.min(radiusStop, inset, ...(container.ownsInset ? insets.values : []));
  };

  /** A corner may have two elliptical axes. Percentages are not px caps. */
  const isOffCap = (raw: string, expected: number | undefined): boolean =>
    expected === undefined ||
    raw
      .trim()
      .split(WHITESPACE)
      .some((axis) => !PX_AXIS.test(axis) || parsePx(axis) !== expected);

  const auditCappedCorner = (entry: ElementAudit, style: CSSStyleDeclaration, prop: CornerProp, ctx: CornerContext) => {
    const { container, stackPosition, stackOuter } = ctx;
    const raw = style[prop];
    const inner = container.stackedRow && stackOuter !== undefined && !stackOuter.has(prop);
    const expected = inner ? 0 : ctx.cap;
    const offScale = isOffCap(raw, expected);
    entry[prop] = {
      value: parsePx(raw) ?? 0,
      unit: 'px',
      knob: inner ? `${container.name} ${stackPosition} inner corner 0` : ctx.cornerKnob,
      offScale,
    };
    if (offScale) {
      entry.violations.push(
        inner
          ? `${prop}: ${raw} is an inner corner of a ${stackPosition} StackedRow (0px)`
          : `${prop}: ${raw} does not match ${container.name} cap (${expected ?? 'unknown'}px)`,
      );
    }
  };

  const auditCappedCorners = (
    el: Element,
    style: CSSStyleDeclaration,
    entry: ElementAudit,
    container: ContainerInfo,
  ): boolean => {
    const data = dataOf(el);
    const stackPosition = data.stackPosition ?? '';
    const stackOuter = lookup(OUTER_CORNERS, stackPosition);
    if (container.stackedRow && !stackOuter) {
      entry.violations.push(
        `data-stack-position: "${stackPosition}" is not a StackedRow position (only, first, middle, last)`,
      );
    }
    const radiusKnob = data.radiusKnob ?? '';
    const spaceKnob = data.spaceKnob ?? '';
    const insets = measureInsets(style);
    const inset = resolveInset(container, spaceKnob, insets);
    if (container.ownsInset) {
      auditOwnedInsets(entry, style, { name: container.name, spaceKnob, insets, inset });
    }
    const cap = resolveCap(container, lookup(_BORDER_RADIUS_KNOB, radiusKnob), inset, insets, stackOuter);
    const cornerKnob = container.ownInset
      ? `${container.name} min(radius:${radiusKnob}, own padding)`
      : `${container.name} min(radius:${radiusKnob}, panelPadding:${spaceKnob})`;
    for (const prop of CORNERS) {
      auditCappedCorner(entry, style, prop, { container, stackPosition, stackOuter, cap, cornerKnob });
    }
    rollUpCornerRadius(entry);
    return true;
  };

  /** One BINARY-part corner axis: px of 0 or the part's half-height is on scale. */
  const isOffBinaryAxis = (axis: string, half: number): boolean => {
    if (!PX_AXIS.test(axis)) {
      return true;
    }
    const value = parsePx(axis) ?? 0;
    // offsetWidth/offsetHeight round to whole px; the painted h/2 does not.
    return value !== 0 && Math.abs(value - half) > 0.5;
  };

  /**
   * Square, or a pill/circle of the part's own shorter edge,
   * at every stop and in every state. Layout size, not the transformed
   * box, so a translated thumb measures the same as a resting one.
   */
  const auditBinaryCorners = (el: Element, style: CSSStyleDeclaration, entry: ElementAudit): boolean => {
    const half = el instanceof HTMLElement ? Math.min(el.offsetWidth, el.offsetHeight) / 2 : Number.NaN;
    const measuredCorners = CORNERS.map((prop) => style[prop].trim().split(WHITESPACE));
    if (!measuredCorners.some((axes) => axes.some((axis) => parsePx(axis) !== 0))) {
      return false;
    }
    for (const [index, prop] of CORNERS.entries()) {
      const raw = style[prop];
      const offScale = measuredCorners[index].some((axis) => isOffBinaryAxis(axis, half));
      entry[prop] = { value: parsePx(raw) ?? 0, unit: 'px', knob: 'BINARY 0 | h/2', offScale };
      if (offScale) {
        entry.violations.push(`${prop}: ${raw} is neither 0 nor BINARY h/2 (${half}px)`);
      }
    }
    rollUpCornerRadius(entry);
    return true;
  };

  const auditRadius = (
    el: Element,
    style: CSSStyleDeclaration,
    entry: ElementAudit,
    container: ContainerInfo,
  ): boolean => {
    if (container.capContainer) {
      return auditCappedCorners(el, style, entry, container);
    }
    if (dataOf(el).radiusResolution === 'BINARY') {
      return auditBinaryCorners(el, style, entry);
    }
    // Ordinary controls and identity recipes retain their existing scales.
    const radius = parsePx(style.borderTopLeftRadius || style.borderRadius);
    return !isPercentageBorderRadius(el) && auditProp(entry, 'borderRadius', radius, _VALID_RADIUS, _reverseRadius);
  };

  // ── Other properties ──────────────────────────────────────────────────────

  // check top; knobs set all sides equally
  const auditBorderWidth = (style: CSSStyleDeclaration, entry: ElementAudit): boolean =>
    auditProp(entry, 'borderWidth', parsePx(style.borderTopWidth), _VALID_BORDER_WIDTH, _reverseBorderWidth);

  const auditGap = (style: CSSStyleDeclaration, entry: ElementAudit): boolean => {
    const rowGap = parsePx(style.rowGap);
    const colGap = parsePx(style.columnGap);
    const row = auditProp(entry, 'rowGap', rowGap, _VALID_GAP, _reverseGap);
    const column = colGap !== rowGap && auditProp(entry, 'columnGap', colGap, _VALID_GAP, _reverseGap);
    return row || column;
  };

  // Only check padding on elements that look like surfaces (have border-radius
  // or border-width already audited). Padding on all elements creates too many
  // false positives from browser defaults and third-party components.
  const auditPadding = (style: CSSStyleDeclaration, entry: ElementAudit, container: ContainerInfo): boolean => {
    const ownedElsewhere = container.capContainer && container.ownsInset;
    if (ownedElsewhere || !(entry.borderRadius || entry.borderWidth)) {
      return false;
    }
    return PADDING_SIDES.map((prop) =>
      auditProp(entry, prop, parsePx(style[prop]), _VALID_PADDING, _reversePadding),
    ).some(Boolean);
  };

  // defaults/fonts.ts takes heading.weight from @tamagui/config/v5:
  // $0–$5 = 600, $6–$8 = 700, $9+ = 800. FontKnobStyles preserves
  // font_heading while changing its family. These are typography defaults,
  // not alternatives to an explicitly declared regular/bold recipe.
  const configuredWeight = (el: Element, fw: number): WeightVerdict => {
    const configuredHeading = el.classList.contains('font_heading') && [600, 700, 800].includes(fw);
    return {
      knob: configuredHeading ? 'configured heading (@tamagui/config/v5)' : _reverseFontWeight(fw),
      offScale: !_VALID_FONT_WEIGHT.has(fw) && !configuredHeading,
      expectation: 'a configured typography weight',
    };
  };

  const declaredWeight = (fw: number, weightKnob: string): WeightVerdict => {
    const expected = ['regular', 'bold'].includes(weightKnob) ? lookup(_FONT_WEIGHT_KNOB, weightKnob) : undefined;
    const knob = `fontWeight:${weightKnob}`;
    return { knob, offScale: expected === undefined || fw !== expected, expectation: knob };
  };

  const auditFontWeight = (el: Element, style: CSSStyleDeclaration, entry: ElementAudit): boolean => {
    const fw = parsePx(style.fontWeight);
    const weightKnob = dataOf(el).fontWeightKnob;
    if (fw === null || (fw === 400 && weightKnob === undefined)) {
      return false;
    }
    const { knob, offScale, expectation } =
      weightKnob === undefined ? configuredWeight(el, fw) : declaredWeight(fw, weightKnob);
    entry.fontWeight = { value: fw, unit: '', knob, offScale };
    if (offScale) {
      entry.violations.push(`fontWeight: ${fw} does not match ${expectation}`);
    }
    return true;
  };

  // Only check elements with text content and where font-family differs from parent
  const TEXT_TAGS = new Set([
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'p',
    'span',
    'a',
    'button',
    'input',
    'textarea',
    'label',
    'select',
    'li',
    'td',
    'th',
    'dt',
    'dd',
    'figcaption',
    'blockquote',
    'pre',
    'code',
  ]);

  const auditFontFamily = (el: Element, style: CSSStyleDeclaration, entry: ElementAudit): boolean => {
    const holdsText =
      TEXT_TAGS.has(el.tagName.toLowerCase()) || (el.childNodes.length === 1 && el.childNodes[0].nodeType === 3);
    const family = style.fontFamily;
    if (!holdsText || !family || (el.parentElement && getComputedStyle(el.parentElement).fontFamily === family)) {
      return false;
    }
    const verdict = _reverseFontFamily(family);
    entry.fontFamily = { value: family, knob: verdict.knob, offScale: verdict.offScale };
    if (verdict.offScale) {
      entry.violations.push(`fontFamily: "${family.split(',')[0].trim()}" is not a registered font token`);
    }
    return true;
  };

  const auditInlineColor = (el: Element, entry: ElementAudit): boolean => {
    const bypass = _checkInlineColors(el);
    if (!bypass) {
      return false;
    }
    entry.inlineColor = {
      value: `${bypass.property}: ${bypass.value}`,
      knob: 'off-scale (hardcoded)',
      offScale: true,
    };
    entry.violations.push(`inlineColor: ${bypass.property}="${bypass.value}" bypasses theme tokens`);
    return true;
  };

  // ── Run the audit ─────────────────────────────────────────────────────────

  /** Audits one element; null when it has nothing audited and nothing violated. */
  const auditElement = (el: Element): ElementAudit | null => {
    const style = getComputedStyle(el);
    const entry: ElementAudit = {
      label: elementLabel(el),
      key: elementKey(el, scope),
      tag: el.tagName.toLowerCase(),
      id: el.id || '',
      classes: [...el.classList].filter((c) => c.length > 3 && !/^[_a-z][a-z0-9]{0,6}-/u.test(c)).slice(0, 5),
      violations: [],
    };
    const container = describeContainer(el, entry);
    // Padding reads the radius and border width audited before it, so the order is fixed.
    const audited = [
      auditRadius(el, style, entry, container),
      auditBorderWidth(style, entry),
      auditGap(style, entry),
      auditPadding(style, entry, container),
      auditFontWeight(el, style, entry),
      auditFontFamily(el, style, entry),
      auditInlineColor(el, entry),
    ];
    return audited.some(Boolean) || entry.violations.length > 0 ? entry : null;
  };

  const auditedElements = candidates.map(auditElement).filter((entry): entry is ElementAudit => entry !== null);
  const violationElements = auditedElements.filter((entry) => entry.violations.length > 0);

  // ── Build summary ─────────────────────────────────────────────────────────

  const countViolations = (isOffScale: (entry: ElementAudit) => boolean | undefined): number =>
    violationElements.filter(isOffScale).length;

  const summary: AuditSummary = {
    totalElements: candidates.length,
    auditedElements: auditedElements.length,
    totalViolations: violationElements.length,
    byProperty: {
      borderRadius: countViolations((e) => e.borderRadius?.offScale),
      borderWidth: countViolations((e) => e.borderWidth?.offScale),
      gap: countViolations((e) => e.rowGap?.offScale === true || e.columnGap?.offScale === true),
      padding: countViolations((e) =>
        [e.paddingTop, e.paddingRight, e.paddingBottom, e.paddingLeft].some((side) => side?.offScale === true),
      ),
      fontWeight: countViolations((e) => e.fontWeight?.offScale),
      fontFamily: countViolations((e) => e.fontFamily?.offScale),
      inlineColor: countViolations((e) => e.inlineColor?.offScale),
    },
  };

  /* oxlint-enable unicorn/consistent-function-scoping */
  return {
    url: window.location.href,
    timestamp: new Date().toISOString(),
    preset: readPreset(),
    scheme: readScheme(),
    summary,
    violations: violationElements,
    elements: auditedElements,
  };
};
