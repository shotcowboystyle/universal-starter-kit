import {
  ensureCompositeFocusRing,
  ensureFocusVisibleRing,
  FOCUS_RING_CLIPPED_OFFSET,
  FOCUS_RING_HALO_OFFSET,
  useTouchSurface,
  isTouchSurface,
  recipeFamilies,
  resolveControlRadius,
  resolveGlyphPaint,
  SIZE_RECIPE_RADIUS_TOKEN_TO_STOP,
  sizeRecipeBoxVariants,
  sizeRecipeForToken,
  sizeRecipeIconVariants,
  sizeRecipeTypeVariants,
  textFieldInset,
  useResolvedKnobs,
  warnOutlineNone,
  warnPositiveTabIndex,
  warnSizeRecipeEscape,
} from '@repo/theme';
import type { SizeRecipeFamilyName } from '@repo/theme';
import { getFontSized } from '@tamagui/get-font-sized';
import type { TextStylePropsBase } from '@tamagui/web';
import { useCallback, useEffect, useState } from 'react';
import type { ChangeEvent, ComponentProps, FocusEvent, ForwardedRef, ReactElement, ReactNode, RefObject } from 'react';
import { Pressable as RNPressable } from 'react-native';
import type {
  ColorTokens,
  FontSizeTokens,
  SizeTokens,
  InputKeyboardType,
  InputTextContentType,
  Input as TInput,
  TamaguiElement,
} from 'tamagui';
import {
  Button as TButton,
  Label,
  Text,
  View,
  XGroup,
  createStyledContext,
  createStyledHOC,
  getVariable,
  isWeb,
  styled,
  useGetThemedIcon,
  useTheme,
} from 'tamagui';
import { Input as UnstyledInput } from 'tamagui/unstyled';

import { useFieldA11y, useFieldDescribedBy } from '../FieldLayout';
import { formButtonColors, formCommonColors, formInputColors } from '../shared/color-ramps';
import { flattenStateStyles, stateClauseValue } from '../shared/flat-states';
import { useControlGrouped } from '../shared/group-context';
import type { StyledHOCProps } from '../shared/styled-hoc-props';
import { useIsInTableCell } from '../shared/table-cell-context';
import { ThemedTextArea } from '../themed-primitives';

/**
 * Native-only accessible name/hint from the field context. Web keeps its
 * audited aria-labelledby/-describedby wiring; iOS needs the strings on the
 * control itself. Spread BEFORE consumer props so an explicit
 * accessibilityLabel / aria-label ejects.
 */
const isNumber = (value: unknown): value is number => typeof value === 'number';

const isString = (value: unknown): value is string => typeof value === 'string';

const useNativeFieldA11yProps = (): { accessibilityLabel?: string; accessibilityHint?: string } | undefined => {
  const fieldA11y = useFieldA11y();
  if (isWeb || fieldA11y == null) {
    return undefined;
  }
  const { label, description } = fieldA11y;
  return {
    ...(label != null && label !== '' ? { accessibilityLabel: label } : undefined),
    ...(description != null && description !== '' ? { accessibilityHint: description } : undefined),
  };
};

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

interface InputContextValue {
  size: FontSizeTokens;
  scaleIcon: number;
  touch: boolean;
  color?: string;
}

const defaultContextValues = {
  size: 'true',
  scaleIcon: 1,
  touch: !isWeb && isTouchSurface(),
  // oxlint-disable-next-line sonarjs/no-undefined-assignment -- the key must exist (Required<…> below) so the styled context knows `color` is a context prop
  color: undefined,
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- key-presence check only; the value types come from InputContextValue
} satisfies Required<Record<keyof InputContextValue, unknown>> & InputContextValue;

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const InputContext = createStyledContext<InputContextValue>(defaultContextValues);

/** Square end-cap of recipe.height — generated, never handwritten. */
const endCapVariantsFromHeights = (heightVariants: Record<string, { height: number }>) =>
  Object.fromEntries(
    Object.entries(heightVariants).map(([token, { height }]) => [
      token,
      { height, width: height, paddingHorizontal: 0 as const },
    ]),
  );

const sizeRecipeEndCapVariants = endCapVariantsFromHeights(recipeFamilies.control.heightVariants);

type SizeRecipe = ReturnType<typeof sizeRecipeForToken>;

/** Props a size resolver reads: the size token and the hydration touch flag. */
interface TouchSizeProps {
  size?: unknown;
  touch?: unknown;
}

/** A size value as its recipe token; anything that is not a single token paints the default row. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- size arrives as any style value (token, number, boolean, clause object)
const recipeToken = (size: unknown): string =>
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- typeof picks the single-token case out of the style value union
  (typeof size === 'string' && size !== '') || typeof size === 'number' ? String(size) : 'true';

/**
 * v2 `size` variant = token table + touch-aware `'...size'` fallback. The
 * fallback read `props.touch`, so this is a component resolver: the table row
 * when the token has one, else the recipe at the frame's touch density.
 */
const sizeResolver =
  <Row extends object>(table: Readonly<Record<string, Row>>, fromRecipe: (recipe: SizeRecipe) => Row) =>
  ({ size, touch }: TouchSizeProps): Row => {
    const token = recipeToken(size);
    return (
      table[token] ??
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- touch is an untyped resolver prop; only a real boolean overrides the surface probe
      fromRecipe(sizeRecipeForToken(token, { touch: typeof touch === 'boolean' ? touch : !isWeb && isTouchSurface() }))
    );
  };

const boxSizeResolver = sizeResolver(recipeFamilies.control.boxVariants ?? sizeRecipeBoxVariants, (recipe) => ({
  height: recipe.height,
  paddingHorizontal: recipe.paddingHorizontal,
  gap: recipe.gap,
}));

const typeSizeResolver = sizeResolver(recipeFamilies.control.typeVariants ?? sizeRecipeTypeVariants, (recipe) => ({
  fontSize: recipe.fontSize,
}));

const iconSizeResolver = sizeResolver(recipeFamilies.control.iconVariants ?? sizeRecipeIconVariants, (recipe) => ({
  width: recipe.iconSize,
  height: recipe.iconSize,
}));

const endCapSizeResolver = sizeResolver(sizeRecipeEndCapVariants, (recipe) => ({
  height: recipe.height,
  width: recipe.height,
  paddingHorizontal: 0,
}));

/** A variant that only exists so the prop is legal (shared through context), painting nothing itself. */
const sizeProp = () => styled.dynamic<SizeTokens | number | false>();
const numberProp = () => styled.dynamic<number>();

// ---------------------------------------------------------------------------
// Focus forwarding
// ---------------------------------------------------------------------------

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const FocusContext = createStyledContext({
  setFocused: (_val: boolean) => {
    // Default outside Input.Box: nothing to focus-track.
  },
  focused: false,
});

/** Focus the target element when the trigger element receives focus. */
export const useForwardFocus = (target: RefObject<TamaguiElement | null>) => {
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (focused && target.current) {
      target.current.focus();
    }
  }, [focused, target]);
  return {
    onFocus: () => {
      setFocused(true);
    },
    onBlur: () => {
      setFocused(false);
    },
    tabIndex: 0,
  };
};

// ---------------------------------------------------------------------------
// Default group styles
// ---------------------------------------------------------------------------

/**
 * Tamagui named transitions (`quick`, etc.) compile to `transition: all …`.
 * That tweens outline-color/width on blur — in dark theme `$outlineColor` is
 * near-white, so the ring flashes white while settling. Scope the frame
 * transition to non-outline paint props instead.
 */
const inputFrameCssTimings = {
  bouncy: 'ease-in 200ms',
  lazy: 'ease-in 600ms',
  slow: 'ease-in 500ms',
  medium: 'ease-in-out 250ms',
  quick: 'ease-in 100ms',
  tooltip: 'ease-in 400ms',
  snappy: 'ease-out 80ms',
  gentle: 'ease-in-out 450ms',
} as const;

const isNamedTransition = (name: string): name is keyof typeof inputFrameCssTimings =>
  Object.hasOwn(inputFrameCssTimings, name);

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const getInputFrameTransitionProps = (
  transition: string | undefined,
): { transition: string } | { style: { transition: string } } | undefined => {
  if (transition === undefined || transition === '') {
    return undefined;
  }
  if (!isWeb) {
    return { transition };
  }
  const timing = isNamedTransition(transition) ? inputFrameCssTimings[transition] : inputFrameCssTimings.quick;
  return {
    // Prefer explicit CSS over Tamagui's `transition: all` named prop.
    style: {
      transition: [
        `background-color ${timing}`,
        `border-color ${timing}`,
        `color ${timing}`,
        `opacity ${timing}`,
        `box-shadow ${timing}`,
        `transform ${timing}`,
      ].join(', '),
    },
  };
};

/** Resting outline: transparent + 0 width so blur never lands on theme `$outlineColor`. */
const inputOutlineRest = {
  outlineWidth: 0,
  outlineColor: 'transparent',
  outlineStyle: 'solid',
} as const;

const inputOutlineFocus = {
  outlineColor: 'outlineColor',
  outlineWidth: 2,
  outlineStyle: 'solid',
  // Inset: Input.Box clips children with overflow:hidden; an outer +2px
  // ring is severed (clipping carve-out).
  outlineOffset: -2,
} as const;

/**
 * Field anatomy (Polaris Connected / Primer TextInputWrapper / Spectrum):
 * one painted Box owns border + radius + ring; Icon/prefix/suffix live inside
 * it; Area is chromeless. Primer: `overflow:hidden` on the wrapper ⇒ inset
 * outline. Polaris: connected adornments sit inside the ring-carrying box.
 * Spectrum: inner input `outline: none`. Tamagui/RN-web drops `className` on
 * XGroup, so the ring keys off `data-mp-*` (not a class).
 */
const AREA_NO_OUTLINE = {
  outlineWidth: 0,
  outlineStyle: 'none' as const,
  outlineColor: 'transparent',
} as const;

type BoxOverflow = 'hidden' | 'visible';

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const boxRingMode = (overflow: BoxOverflow, paintsRing: boolean): 'inset' | 'outset' | undefined => {
  if (!paintsRing) {
    return undefined;
  }
  return overflow === 'hidden' ? 'inset' : 'outset';
};

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const boxRingOffset = (mode: 'inset' | 'outset' | undefined): number =>
  // Both branches are sanctioned offsets: the clipping inset when the
  // Box clips its adornments, the shape halo when it does not.
  mode === 'outset' ? FOCUS_RING_HALO_OFFSET : FOCUS_RING_CLIPPED_OFFSET;

export const inputPartsRingCss = `/* LC-71: ring on Box (adornments inside); Area never outlines.
   Inset iff the Box clips (overflow:hidden). Do not :has(:focus-visible) on
   every descendant — SearchInput clear ✕ is a second focusable. */
[data-mp-input-box][data-mp-ring="inset"]:has(input:focus),
[data-mp-input-box][data-mp-ring="inset"]:has(textarea:focus),
[data-mp-input-box][data-mp-ring="inset"]:has([data-mp-input-area]:focus),
[data-mp-input-box][data-mp-ring="inset"]:focus-visible {
  outline: 2px solid var(--outlineColor, var(--c-outlineColor, CanvasText)) !important;
  outline-offset: -2px !important;
}
[data-mp-input-box][data-mp-ring="outset"]:has(input:focus),
[data-mp-input-box][data-mp-ring="outset"]:has(textarea:focus),
[data-mp-input-box][data-mp-ring="outset"]:has([data-mp-input-area]:focus),
[data-mp-input-box][data-mp-ring="outset"]:focus-visible {
  outline: 2px solid var(--outlineColor, var(--c-outlineColor, CanvasText)) !important;
  outline-offset: 2px !important;
}
[data-mp-input-area],
[data-mp-input-area]:focus,
[data-mp-input-area]:focus-visible,
[data-mp-input-box] input,
[data-mp-input-box] textarea,
[data-mp-input-box] [contenteditable] {
  outline: none !important;
  box-shadow: none !important;
}
/* LC-84: Area is chromeless. Zero UA pad on the single-line input only —
   textarea keeps ThemedTextArea's equal padX/padY inset. */
input[data-mp-input-area] {
  padding: 0 !important;
}`;

const INPUT_PARTS_RING_STYLE_ID = 'mp-input-parts-ring-anatomy';

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const ensureInputPartsFocusRing = (): void => {
  if (typeof document === 'undefined') {
    return;
  }
  if (document.querySelector(`#${INPUT_PARTS_RING_STYLE_ID}`)) {
    return;
  }
  const tag = document.createElement('style');
  tag.id = INPUT_PARTS_RING_STYLE_ID;
  tag.textContent = inputPartsRingCss;
  document.head.append(tag);
};

interface WebBoxRingAttrs {
  className?: string;
  'data-mp-input-box': 'true';
  'data-mp-ring'?: 'inset' | 'outset';
}

interface WebAreaAttrs {
  className: string;
  'data-mp-input-area': 'true';
}

const webBoxRingAttrs = (
  overflow: BoxOverflow,
  paintsRing: boolean,
  extraClass?: string,
): WebBoxRingAttrs | undefined => {
  if (!isWeb) {
    return undefined;
  }
  const mode = boxRingMode(overflow, paintsRing);
  const className = [paintsRing ? 'mp-composite-ring' : undefined, extraClass].filter(Boolean).join(' ');
  return {
    ...(className === '' ? undefined : { className }),
    'data-mp-input-box': 'true',
    ...(mode === undefined ? undefined : { 'data-mp-ring': mode }),
  };
};

const webAreaAttrs = (extraClass?: string): WebAreaAttrs | undefined => {
  if (!isWeb) {
    return undefined;
  }
  const className = ['mp-input-area', extraClass].filter(Boolean).join(' ');
  return {
    className,
    'data-mp-input-area': 'true',
  };
};

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const defaultInputGroupStyles = flattenStateStyles({
  fontFamily: 'body',
  borderWidth: 1,
  color: 'color',

  borderColor: formInputColors.border.base,
  backgroundColor: formInputColors.background.base,

  minWidth: 0,
  ...inputOutlineRest,

  hoverStyle: {
    borderColor: formInputColors.border.hover,
  },

  // Any-focus only shifts the border. The ring lives on
  // `focusVisibleStyle` and on `[data-mp-ring]:has(input:focus)` so
  // button-like Boxes (Select, pagination) do not ring on mouse click.
  focusStyle: {
    borderColor: formInputColors.border.focus,
  },

  focusVisibleStyle: {
    borderColor: formInputColors.border.focus,
    ...inputOutlineFocus,
  },
} as const);

// ---------------------------------------------------------------------------
// Input.Box  (XGroup wrapper with focus management)
// ---------------------------------------------------------------------------

/**
 * Input.Box — size-recipe family is `control` (same as Button).
 * Named family tables; `sizeRecipe*Variants` remain the generated aliases.
 */
const InputGroupFrame = styled(XGroup, {
  justifyContent: 'space-between',
  alignItems: 'center',
  context: InputContext,
  overflow: 'hidden',
  // The Box is not a tab stop of its own (v2: `focusable={false}` on native).
  tabIndex: -1,
  // className on XGroup is best-effort (often dropped). The styleable
  // spread stamps data-mp-input-box / data-mp-ring; CSS keys off those.
  ...(isWeb ? { className: 'mp-composite-ring' } : undefined),

  variants: {
    touch: { true: {}, false: {} },
    unstyled: {
      false: defaultInputGroupStyles,
    },
    scaleIcon: numberProp(),
    size: sizeProp(),
  } as const,
  defaultVariants: {
    unstyled: process.env.TAMAGUI_HEADLESS === '1',
  },
}).resolve(boxSizeResolver);

/**
 * Fabric + Tamagui XGroup often claims the responder without firing `onPress`,
 * so Select/Date/Combobox triggers look tappable but never open. On native,
 * own the gesture with a core RN Pressable and disable hit-testing on the
 * XGroup chrome (buttons that must stay tappable — clear, chip dismiss —
 * should sit outside InputParts.Box, e.g. FloatingPanel triggerEnd).
 */
/** Event-free: the same handler goes to RN Pressable (native) and XGroup (web), whose event types differ. */
type PressHandler = () => void;

const wrapNativePressable = (node: ReactElement, onPress?: PressHandler, disabled = false): ReactElement => {
  if (isWeb || !onPress) {
    return node;
  }
  return (
    <RNPressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={disabled ? { opacity: 0.5 } : undefined}>
      <View
        pointerEvents="none"
        collapsable={false}
        width="100%">
        {node}
      </View>
    </RNPressable>
  );
};

type FrameSizeProps = Pick<ComponentProps<typeof InputGroupFrame>, 'height' | 'paddingHorizontal'>;

type RadiusKnob = ReturnType<typeof useResolvedKnobs>['knobProps']['borderRadius']['borderRadius'];

const isRadiusToken = (token: RadiusKnob): token is keyof typeof SIZE_RECIPE_RADIUS_TOKEN_TO_STOP =>
  Object.hasOwn(SIZE_RECIPE_RADIUS_TOKEN_TO_STOP, token);

/** Medium (size-table) corners; undefined when the knob picked another radius stop. */
const resolveTableRadius = (
  radiusToken: RadiusKnob,
  sizeToken: string,
  family: SizeRecipeFamilyName,
): { borderRadius: number } | undefined => {
  const radiusStop = isRadiusToken(radiusToken) ? SIZE_RECIPE_RADIUS_TOKEN_TO_STOP[radiusToken] : undefined;
  if (radiusStop !== undefined && radiusStop !== 'medium') {
    return undefined;
  }
  return {
    borderRadius: resolveControlRadius(sizeRecipeForToken(sizeToken, { family }), 'medium').radius,
  };
};

const resolveBoxOverflow = (paintsRing: boolean, hasElevation: boolean, hasWebPressSlop: boolean): BoxOverflow => {
  const elevationClipsShadow = hasElevation && !isWeb;
  return paintsRing && !elevationClipsShadow && !hasWebPressSlop ? 'hidden' : 'visible';
};

/** Splits explicit numeric height/padding (escape hatch) from pass-through values. */
const resolveSizeOverrides = (
  { height, paddingHorizontal }: FrameSizeProps,
  sizeRecipeEscape: string | undefined,
  fieldInset: number,
) => {
  const escaped = sizeRecipeEscape !== undefined && sizeRecipeEscape.trim().length > 0;
  const paddingPassesThrough = !isNumber(paddingHorizontal) && paddingHorizontal != null;
  return {
    escapeOverride: escaped
      ? {
          ...(isNumber(height) ? { height } : undefined),
          ...(isNumber(paddingHorizontal) ? { paddingHorizontal } : undefined),
        }
      : undefined,
    passthrough: {
      ...(!isNumber(height) && height != null ? { height } : undefined),
      ...(paddingPassesThrough ? { paddingHorizontal } : undefined),
    },
    insetPad: escaped || paddingPassesThrough ? undefined : { paddingHorizontal: fieldInset },
  };
};

// Covered by an overlay panel (see `suppressFocusRing` doc): keep the focus
// border color but draw no ring on either focus path. This is an intentional
// a11y exception: the open panel is the focus affordance while it covers this
// box. Hoisted so the JSX spread does not re-specify focusStyle /
// focusVisibleStyle literally (TS2783 under the build tsconfig).
const SUPPRESSED_RING_PROPS = {
  focusStyle: { borderColor: formInputColors.border.focus, ...inputOutlineRest },
  focusVisibleStyle: {
    borderColor: formInputColors.border.focus,
    ...inputOutlineRest,
  },
};

type ResolvedControl = ReturnType<typeof useResolvedKnobs>['control'];

const resolveFocusRingProps = (ringed: boolean, control: ResolvedControl, ringMode: ReturnType<typeof boxRingMode>) =>
  ringed
    ? {
        // Text-entry carve-out: inner Area focus means typing
        // is next, so the Box rings on any focus — including click.
        // CSS `[data-mp-ring]` is the sync path; this is the token-
        // resolved backup (and the native path). Button-like Boxes
        // (Select) do not set `focused` (no Area onFocus).
        borderColor: formInputColors.border.focus,
        ...ensureFocusVisibleRing({
          ...inputOutlineFocus,
          ...control.focusKnobProps,
          ...control.focusVisibleKnobProps,
          outlineOffset: boxRingOffset(ringMode),
        }),
      }
    : {
        // Explicit rest — avoid leaving theme `$outlineColor` (near-white in
        // dark) as the computed outline-color while width settles.
        // Keep outline-transparent rest (border-flicker fix); do not warn.
        ...inputOutlineRest,
      };

interface InputGroupExtraProps {
  /**
   * OVERLAY_ANCHOR_GAP rule (theme/layoutTokens) — one surface owner per
   * overlay: while a floating panel intentionally covers this box (Select's
   * macOS-style listbox), the box must not paint its focus ring. The ring
   * sits outside the border box (outline + offset), so a covering panel can
   * never hide it — it ghosts around the panel's corners as a doubled edge.
   */
  suppressFocusRing?: boolean;
  /**
   * Size-recipe family. Input stays on `"control"` (same as Button default).
   * No per-input tweaks.
   */
  recipeFamily?: SizeRecipeFamilyName;
  /**
   * Opt-in to an explicit numeric `height` / `paddingHorizontal`. Required
   * when those props are numbers; without it DEV-warns `size-recipe-escape`
   * and the size recipe still wins.
   */
  sizeRecipeEscape?: string;
  onPress?: PressHandler;
  disabled?: boolean;
  'data-mp-press-slop'?: string;
}

type InputGroupAllProps = StyledHOCProps<typeof InputGroupFrame, InputGroupExtraProps>;

/** DEV guardrails (tree-shaken in production). */
const warnGroupProps = (
  props: ComponentProps<typeof InputGroupFrame>,
  sizing: { height: unknown; paddingHorizontal: unknown; sizeRecipeEscape: string | undefined },
) => {
  warnPositiveTabIndex({
    value: props.tabIndex,
    component: 'Input.Box',
  });
  // v2 read the consumer's focusVisibleStyle; v3 carries it as a focus-visible clause.
  const ringStyle = stateClauseValue(props.outlineStyle, 'focus-visible');
  const ringWidth = stateClauseValue(props.outlineWidth, 'focus-visible');
  warnOutlineNone(
    {
      outlineStyle: isString(ringStyle) ? ringStyle : undefined,
      outlineWidth: isNumber(ringWidth) || ringWidth === '0' ? Number(ringWidth) : undefined,
    },
    {
      component: 'Input.Box',
    },
  );
  warnSizeRecipeEscape({
    height: sizing.height,
    paddingHorizontal: sizing.paddingHorizontal,
    sizeRecipeEscape: sizing.sizeRecipeEscape,
    component: 'Input.Box',
    id: isString(props.id) ? props.id : undefined,
  });
};

type ResolvedKnobProps = ReturnType<typeof useResolvedKnobs>['knobProps'];

/**
 * Standalone Box clips children to radius → inset ring. Grouped / in-cell
 * frames leave overflow visible and do not paint their own ring.
 * On native, an elevation token must not share a clipsToBounds layer
 * with the shadow (iOS masks the layer's own drop shadow). Web box-shadow
 * paints outside overflow:hidden, so the ring clip can stay.
 */
const useBoxRing = (props: ComponentProps<typeof InputGroupFrame>, knobProps: ResolvedKnobProps) => {
  const grouped = useControlGrouped();
  const inTableCell = useIsInTableCell();
  const paintsRing = !grouped && !inTableCell;
  // oxlint-disable-next-line anti-slop/no-reflect-get -- data-* attributes are not part of the frame's prop type
  const hasWebPressSlop = isWeb && Reflect.get(props, 'data-mp-press-slop') != null;
  const boxOverflow = resolveBoxOverflow(paintsRing, knobProps.elevation != null, hasWebPressSlop);
  if (isWeb) {
    ensureCompositeFocusRing();
    ensureInputPartsFocusRing();
  }
  return {
    grouped,
    inTableCell,
    boxOverflow,
    ringMode: boxRingMode(boxOverflow, paintsRing),
    boxRingAttrs: webBoxRingAttrs(boxOverflow, paintsRing, props.className),
  };
};

interface BoxSizingInput {
  props: ComponentProps<typeof InputGroupFrame>;
  knobProps: ResolvedKnobProps;
  recipeFamily: SizeRecipeFamilyName;
  hydrationTouch: boolean;
  height: ComponentProps<typeof InputGroupFrame>['height'];
  paddingHorizontal: ComponentProps<typeof InputGroupFrame>['paddingHorizontal'];
  sizeRecipeEscape: string | undefined;
}

/** Recipe height / padding / radius for the box, plus the escape-hatch overrides. */
const resolveBoxSizing = ({
  props,
  knobProps,
  recipeFamily,
  hydrationTouch,
  height,
  paddingHorizontal,
  sizeRecipeEscape,
}: BoxSizingInput) => {
  // oxlint-disable-next-line typescript/no-base-to-string -- size is a token, number or boolean here; the object member is v3's clause form, which no caller passes for size
  const sizeToken = String(props.size ?? knobProps.sizeToken);
  const familyRecipe = sizeRecipeForToken(sizeToken, {
    touch: hydrationTouch,
    family: recipeFamily,
  });
  const controlFragment =
    recipeFamily === 'control' && sizeToken === knobProps.sizeToken
      ? knobProps.control
      : {
          height: familyRecipe.height,
          paddingHorizontal: familyRecipe.paddingHorizontal,
          gap: familyRecipe.gap,
        };
  // Text-field inset, not the button ladder padX. Multiline Box
  // (height="auto") leaves padX to ThemedTextArea so padX === padY.
  const fieldInset = height === 'auto' ? 0 : textFieldInset(familyRecipe);
  const { escapeOverride, passthrough, insetPad } = resolveSizeOverrides(
    { height, paddingHorizontal },
    sizeRecipeEscape,
    fieldInset,
  );
  return {
    controlFragment,
    sizeTableRadius: resolveTableRadius(knobProps.borderRadius.borderRadius, sizeToken, recipeFamily),
    sizeRecipeEscapeOverride: escapeOverride,
    passthroughSizeProps: passthrough,
    insetPadProps: insetPad,
  };
};

/** Hooks and resolved geometry for an Input.Box; the three frame variants only differ in how they paint it. */
const useGroupModel = (groupProps: InputGroupAllProps) => {
  const {
    // oxlint-disable-next-line typescript/no-unsafe-assignment -- tamagui types styled-component `children` as any
    children,
    onPress,
    disabled,
    suppressFocusRing,
    recipeFamily,
    sizeRecipeEscape,
    height,
    paddingHorizontal,
    ...props
  } = groupProps;
  const [focused, setFocused] = useState(false);
  const hydrationTouch = useTouchSurface();
  const { knobProps, control, disabledState } = useResolvedKnobs();
  const ring = useBoxRing(props, knobProps);
  warnGroupProps(props, { height, paddingHorizontal, sizeRecipeEscape });
  const sizing = resolveBoxSizing({
    props,
    knobProps,
    recipeFamily: recipeFamily ?? 'control',
    hydrationTouch,
    height,
    paddingHorizontal,
    sizeRecipeEscape,
  });

  return {
    ...ring,
    ...sizing,
    // oxlint-disable-next-line typescript/no-unsafe-assignment -- tamagui types styled-component `children` as any
    children,
    onPress,
    disabled,
    props,
    focused,
    setFocused,
    hydrationTouch,
    knobProps,
    control,
    disabledState,
    // Native Pressable owns onPress; do not also pass it to XGroup (double-fire).
    framePressProps: isWeb ? { onPress, disabled } : { disabled },
    suppressedRingProps: suppressFocusRing ? SUPPRESSED_RING_PROPS : undefined,
    ringActive: focused && !suppressFocusRing,
  };
};

type GroupModel = ReturnType<typeof useGroupModel>;
type GroupFrameRef = ComponentProps<typeof InputGroupFrame>['ref'];

/** Chromeless rendering inside table cells. */
const renderCellFrame = (m: GroupModel, forwardedRef: GroupFrameRef) => (
  <FocusContext.Provider
    focused={m.focused}
    setFocused={m.setFocused}>
    {wrapNativePressable(
      <InputGroupFrame
        touch={m.hydrationTouch}
        ref={forwardedRef}
        borderWidth={0}
        borderRadius={0}
        backgroundColor="transparent"
        // Expanded (not the `flex` shorthand): the shorthand's basis-0
        // beats consumer width/flex overrides in the merge, collapsing
        // fixed-size boxes (OTP digit cells) to 0pt inside row layouts.
        // Basis auto keeps explicit widths as the base; lone inputs in
        // column cells still grow to fill exactly as before.
        flexGrow={1}
        flexShrink={1}
        flexBasis="auto"
        // The chromeless frame must never lay out
        // wider than its cell — cap at the cell width and allow shrink
        // below the inner input's intrinsic width.
        maxWidth="100%"
        minWidth={0}
        {...m.props}
        {...m.controlFragment}
        {...m.passthroughSizeProps}
        {...m.insetPadProps}
        {...m.sizeRecipeEscapeOverride}
        {...m.framePressProps}
        {...m.boxRingAttrs}
        overflow={m.boxOverflow}>
        {m.children}
      </InputGroupFrame>,
      m.onPress,
      m.disabled,
    )}
  </FocusContext.Provider>
);

const renderGroupedFrame = (m: GroupModel, forwardedRef: GroupFrameRef) =>
  wrapNativePressable(
    <InputGroupFrame
      touch={m.hydrationTouch}
      ref={forwardedRef}
      borderWidth={0}
      borderRadius={0}
      backgroundColor="transparent"
      flex={1}
      {...m.props}
      {...m.passthroughSizeProps}
      {...m.insetPadProps}
      {...m.sizeRecipeEscapeOverride}
      {...m.framePressProps}
      {...m.boxRingAttrs}
      overflow={m.boxOverflow}>
      {m.children}
    </InputGroupFrame>,
    m.onPress,
    m.disabled,
  );

/** Standalone Box chrome: fill, border, elevation, hover/press/focus states and the ring. */
const standaloneChrome = (m: GroupModel) => {
  const { knobProps, control } = m;
  return {
    ...knobProps.body,
    size: knobProps.sizeToken,
    ...m.controlFragment,
    backgroundColor: knobProps.inputBackground,
    ...(knobProps.elevation == null ? undefined : knobProps.elevationChrome),
    ...knobProps.borderRadius,
    ...m.sizeTableRadius,
    ...getInputFrameTransitionProps(isString(knobProps.transition) ? knobProps.transition : undefined),
    hoverStyle: {
      borderColor: formInputColors.border.hover,
      ...control.hoverKnobProps,
    },
    pressStyle: {
      ...control.pressKnobProps,
    },
    focusStyle: {
      borderColor: formInputColors.border.focus,
      ...control.focusKnobProps,
    },
    focusVisibleStyle: ensureFocusVisibleRing({
      borderColor: formInputColors.border.focus,
      ...inputOutlineFocus,
      ...control.focusVisibleKnobProps,
      outlineOffset: boxRingOffset(m.ringMode),
    }),
  };
};

// DISABLED-VISIBLE: the input frame is text-bearing chrome —
// keepLabel washes fill/border (value text keeps >= AA) and
// dimWhole leaves the dim to the FieldLayout assembly. Read-only
// never reaches this branch (a different state, never dimmed).
const disabledChrome = (m: GroupModel) =>
  m.disabled
    ? {
        ...m.disabledState.surfaceKnobProps,
        hoverStyle: { ...m.disabledState.surfaceKnobProps },
      }
    : undefined;

const renderStandaloneFrame = (m: GroupModel, forwardedRef: GroupFrameRef) => (
  <FocusContext.Provider
    focused={m.focused}
    setFocused={m.setFocused}>
    {wrapNativePressable(
      <InputGroupFrame
        touch={m.hydrationTouch}
        ref={forwardedRef}
        // Merged first (a later state fragment replaces an earlier one whole),
        // then folded into v3 state clauses.
        {...flattenStateStyles({
          ...standaloneChrome(m),
          ...m.props,
          ...m.passthroughSizeProps,
          ...m.insetPadProps,
          ...m.sizeRecipeEscapeOverride,
          ...m.framePressProps,
          ...m.boxRingAttrs,
          ...resolveFocusRingProps(m.ringActive, m.control, m.ringMode),
          ...m.suppressedRingProps,
          ...disabledChrome(m),
        })}
        overflow={m.boxOverflow}>
        {m.children}
      </InputGroupFrame>,
      m.onPress,
      m.disabled,
    )}
  </FocusContext.Provider>
);

const InputGroupImpl = createStyledHOC(
  InputGroupFrame,
  (groupProps: StyledHOCProps<typeof InputGroupFrame, InputGroupExtraProps>, forwardedRef) => {
    const model = useGroupModel(groupProps);
    if (model.inTableCell) {
      return renderCellFrame(model, forwardedRef);
    }
    if (model.grouped) {
      return renderGroupedFrame(model, forwardedRef);
    }
    return renderStandaloneFrame(model, forwardedRef);
  },
);

// ---------------------------------------------------------------------------
// Input size variant helper
// ---------------------------------------------------------------------------

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const KEYBOARD_TO_INPUT_MODE = {
  'phone-pad': 'tel',
  'number-pad': 'numeric',
  'decimal-pad': 'decimal',
  'email-address': 'email',
  numeric: 'numeric',
} as const;

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const INPUT_MODE_TO_KEYBOARD = {
  tel: 'phone-pad',
  numeric: 'number-pad',
  decimal: 'decimal-pad',
  email: 'email-address',
} as const;

/**
 * The inputMode values the keyboard map produces. A subset of the DOM/RN inputMode union,
 * derived from the table rather than restated, so the two cannot drift.
 */
export type MappedInputMode = (typeof KEYBOARD_TO_INPUT_MODE)[keyof typeof KEYBOARD_TO_INPUT_MODE];

/** The keyboardType values the keyboard map produces. A subset of tamagui's InputKeyboardType. */
export type MappedKeyboardType = (typeof INPUT_MODE_TO_KEYBOARD)[keyof typeof INPUT_MODE_TO_KEYBOARD];

/**
 * Every inputMode the underlying Input accepts, read off the component rather
 * than restated. Wider than MappedInputMode: the table only produces
 * four of these, but a consumer may pass "text", "url" or "search" directly,
 * and typing the read as the narrow set would be a lie about what arrives.
 */
export type InputModeValue = ComponentProps<typeof TInput>['inputMode'];

const isKeyboardType = (value: string): value is keyof typeof KEYBOARD_TO_INPUT_MODE =>
  Object.hasOwn(KEYBOARD_TO_INPUT_MODE, value);

const isInputMode = (value: string): value is keyof typeof INPUT_MODE_TO_KEYBOARD =>
  Object.hasOwn(INPUT_MODE_TO_KEYBOARD, value);

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const mapKeyboardTypeToInputMode = (keyboardType?: string): MappedInputMode | undefined => {
  if (keyboardType === undefined || !isKeyboardType(keyboardType)) {
    return undefined;
  }
  return KEYBOARD_TO_INPUT_MODE[keyboardType];
};

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const mapInputModeToKeyboardType = (inputMode?: string): MappedKeyboardType | undefined => {
  if (inputMode === undefined || !isInputMode(inputMode)) {
    return undefined;
  }
  return INPUT_MODE_TO_KEYBOARD[inputMode];
};

const sizeTokenOrTrue = (val: SizeTokens | undefined) => (val === undefined || val === '' ? 'true' : String(val));

const defaultTouchSurface = () => !isWeb && isTouchSurface();

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const inputSizeVariant = (val: SizeTokens | undefined, extras?: { props: { touch?: boolean } }) => {
  const recipe = sizeRecipeForToken(sizeTokenOrTrue(val), {
    touch: extras?.props.touch ?? defaultTouchSurface(),
  });
  return {
    fontSize: recipe.fontSize,
    // Area is chromeless — inset lives on Input.Box / ThemedTextArea.
    paddingHorizontal: 0,
  };
};

// ---------------------------------------------------------------------------
// Input.Area  (actual text input — unstyled Tamagui Input)
// ---------------------------------------------------------------------------

// v2 `unstyled: true` = v3's unstyled behavior primitive (tamagui's Input adds the skin).
const InputFrame = styled(UnstyledInput, {
  context: InputContext,
  // The Area never paints a ring. Chrome's UA :focus-visible outline
  // on <input> is the "ring cuts the control in half" defect (magnifier sits
  // outside). Kill it at rest and on focus; the Box owns the ring.
  // Area is chromeless — pad lives on Box (or ThemedTextArea).
  padding: 0,
  paddingHorizontal: 0,
  paddingVertical: 0,
  // Plain values carry no focus clause, so focus keeps the same reset.
  outlineWidth: 0,
  outlineStyle: 'none',
  outlineColor: 'transparent',
  ...(isWeb ? { className: 'mp-input-area' } : undefined),
  variants: {
    touch: { true: {}, false: {} },
    size: sizeProp(),
    scaleIcon: numberProp(),
  } as const,
}).resolve(typeSizeResolver);

const isObjectLike = (value: unknown): value is object => typeof value === 'object' && value !== null;

interface AreaChangeEvent {
  target?: EventTarget | number | null;
  nativeEvent?: Event | { text?: string };
}

/** Web: `target.value`. Native: `nativeEvent.text`. */
const readChangeText = ({ target, nativeEvent }: AreaChangeEvent): string => {
  if (isObjectLike(target) && 'value' in target && isString(target.value)) {
    return target.value;
  }
  return isObjectLike(nativeEvent) && 'text' in nativeEvent && isString(nativeEvent.text) ? nativeEvent.text : '';
};

const AUTO_COMPLETE_BY_CONTENT_TYPE = {
  emailAddress: 'email',
  password: 'current-password',
  telephoneNumber: 'tel',
  oneTimeCode: 'one-time-code',
} as const;

const hasAutoComplete = (
  textContentType: InputTextContentType | undefined,
): textContentType is keyof typeof AUTO_COMPLETE_BY_CONTENT_TYPE =>
  textContentType !== undefined && Object.hasOwn(AUTO_COMPLETE_BY_CONTENT_TYPE, textContentType);

const autoCompleteFor = (textContentType: InputTextContentType | undefined) =>
  hasAutoComplete(textContentType) ? AUTO_COMPLETE_BY_CONTENT_TYPE[textContentType] : undefined;

type AreaDims = Pick<
  ComponentProps<typeof InputFrame>,
  'flex' | 'width' | 'minWidth' | 'maxWidth' | 'height' | 'minHeight' | 'maxHeight'
>;

const hugWidthProps = ({ width, minWidth, maxWidth }: AreaDims) =>
  isNumber(width) ? { width, minWidth: minWidth ?? width, maxWidth: maxWidth ?? width } : undefined;

const wrapperHeightProps = ({ height, minHeight, maxHeight }: AreaDims) =>
  height == null ? undefined : { height, minHeight: minHeight ?? 0, maxHeight };

/** Duration (and any Area with a numeric width / flex 0) must not sit inside a flex:1 wrapper. */
const areaWrapperProps = (dims: AreaDims, inTableCell: boolean) => {
  const hugWidth = dims.flex === 0 || isNumber(dims.width);
  return {
    flex: hugWidth ? 0 : 1,
    ...(hugWidth ? hugWidthProps(dims) : undefined),
    ...wrapperHeightProps(dims),
    ...(inTableCell ? { minWidth: 0 } : undefined),
  };
};

const areaDimensionProps = ({ flex, width, minWidth, maxWidth, height, minHeight, maxHeight }: AreaDims) => ({
  ...(flex == null ? undefined : { flex }),
  ...(width == null ? undefined : { width, minWidth, maxWidth }),
  ...(height == null ? undefined : { height, minHeight, maxHeight }),
});

/** Beat the UA / `$true` 44px min on <input> when a recipe height is set (Duration size:$3 is 36; a 44 input overflows the box). */
const areaHeightStyle = ({ height, minHeight, maxHeight }: AreaDims) =>
  isWeb && isNumber(height)
    ? {
        style: {
          height,
          minHeight: isNumber(minHeight) ? minHeight : 0,
          maxHeight: isNumber(maxHeight) ? maxHeight : height,
        },
      }
    : undefined;

// Do not strip native keyboard hints. Map phone-pad↔tel,
// number-pad↔numeric, decimal-pad↔decimal, email-address↔email.
const resolveKeyboardHints = (inputMode: InputModeValue | undefined, keyboardType: InputKeyboardType | undefined) => {
  const resolvedInputMode = inputMode ?? mapKeyboardTypeToInputMode(keyboardType);
  return {
    inputMode: resolvedInputMode,
    keyboardType: keyboardType ?? mapInputModeToKeyboardType(resolvedInputMode),
  };
};

const resolvePlaceholderColor = (theme: ReturnType<typeof useTheme>) =>
  // SAFETY: theme values are resolved color strings; the prop type lists only color tokens but RN/RN-web accept any color string
  (isString(theme.placeholderColor?.val) ? theme.placeholderColor.val : 'placeholderColor') as ColorTokens;

/** Both text callbacks fire from one change event; no handler at all when neither is given. */
const combineChangeHandlers = (
  onChangeText: ((text: string) => void) | undefined,
  onChange: ((e: ChangeEvent<HTMLInputElement>) => void) | undefined,
) =>
  onChangeText || onChange
    ? (e: ChangeEvent<HTMLInputElement>) => {
        onChangeText?.(readChangeText(e));
        onChange?.(e);
      }
    : undefined;

const InputAreaImpl = createStyledHOC(
  InputFrame,
  (
    areaProps: StyledHOCProps<
      typeof InputFrame,
      {
        secureTextEntry?: boolean;
        keyboardType?: InputKeyboardType;
        textContentType?: InputTextContentType;
        onChangeText?: (text: string) => void;
      }
    >,
    ref,
  ) => {
    const { setFocused } = FocusContext.useStyledContext();
    const hydrationTouch = useTouchSurface();
    const { size } = InputContext.useStyledContext();
    const {
      secureTextEntry,
      keyboardType,
      textContentType,
      onChangeText,
      onChange: onChangeProp,
      onFocus: onFocusProp,
      onBlur: onBlurProp,
      className: classNameProp,
      inputMode: inputModeProp,
      flex: flexProp,
      width: widthProp,
      minWidth: minWidthProp,
      maxWidth: maxWidthProp,
      height: heightProp,
      minHeight: minHeightProp,
      maxHeight: maxHeightProp,
      ...props
    } = areaProps;
    const { knobProps } = useResolvedKnobs();
    const theme = useTheme();
    const fieldDescribedBy = useFieldDescribedBy();
    const nativeA11yProps = useNativeFieldA11yProps();
    const inTableCell = useIsInTableCell();
    const placeholderTextColor = resolvePlaceholderColor(theme);
    if (isWeb) {
      ensureInputPartsFocusRing();
    }
    const { inputMode: resolvedInputMode, keyboardType: resolvedKeyboardType } = resolveKeyboardHints(
      inputModeProp,
      keyboardType,
    );
    // A hugging Area (numeric width / flex 0) skips the flex:1 wrapper — that
    // wrapper grows with the Box, then Section's justifyContent:center floats
    // the cluster in the leftover space. OTP still pins width on Box, not Area,
    // so it keeps the grow wrapper.
    const dims: AreaDims = {
      flex: flexProp,
      width: widthProp,
      minWidth: minWidthProp,
      maxWidth: maxWidthProp,
      height: heightProp,
      minHeight: minHeightProp,
      maxHeight: maxHeightProp,
    };

    return (
      // In a table cell the flex wrapper and the raw
      // input must be allowed to shrink below the <input>'s intrinsic width
      // (min-width:auto floors flex items at it); width 100% makes the input
      // adopt the flexed width instead of its size-attribute default. Explicit
      // consumer widths (OTP digit boxes) still win via the later spread.
      <View {...areaWrapperProps(dims, inTableCell)}>
        <InputFrame
          touch={hydrationTouch}
          aria-describedby={fieldDescribedBy}
          {...nativeA11yProps}
          ref={ref}
          size={size}
          {...knobProps.controlType}
          color={knobProps.textAccentColor}
          placeholderTextColor={placeholderTextColor}
          {...(inTableCell ? { width: '100%' as const, minWidth: 0 } : undefined)}
          {...knobProps.body}
          type={secureTextEntry ? 'password' : props.type}
          padding={0}
          // size-recipe-escape: zero-reset — Input.Box owns the inset; the inner field paints no padding
          paddingHorizontal={0}
          paddingVertical={0}
          keyboardType={resolvedKeyboardType}
          textContentType={textContentType}
          inputMode={resolvedInputMode}
          autoComplete={autoCompleteFor(textContentType)}
          {...props}
          {...areaDimensionProps(dims)}
          {...webAreaAttrs(classNameProp)}
          {...areaHeightStyle(dims)}
          // Plain values after the consumer spread replace any focus clause
          // too, so no state can put a ring back on the field.
          {...AREA_NO_OUTLINE}
          onFocus={(e: FocusEvent<HTMLInputElement>) => {
            setFocused(true);
            onFocusProp?.(e);
          }}
          onBlur={(e: FocusEvent<HTMLInputElement>) => {
            setFocused(false);
            onBlurProp?.(e);
          }}
          onChange={combineChangeHandlers(onChangeText, onChangeProp)}
        />
      </View>
    );
  },
);

// ---------------------------------------------------------------------------
// Input.Section  (XGroup.Item wrapper)
// ---------------------------------------------------------------------------

const InputSection = styled(XGroup.Item, {
  justifyContent: 'center',
  alignItems: 'center',
  context: InputContext,
  variants: {
    touch: { true: {}, false: {} },
    scaleIcon: numberProp(),
  } as const,
});

// ---------------------------------------------------------------------------
// Input.Button
// ---------------------------------------------------------------------------

const InputButton = styled(TButton, {
  context: InputContext,
  justifyContent: 'center',
  alignItems: 'center',
  borderWidth: 0,
  borderRadius: 0,
  backgroundColor: `transparent hover:${formButtonColors.background.hover} press:${formButtonColors.background.active}`,

  variants: {
    touch: { true: {}, false: {} },
    scaleIcon: numberProp(),
    size: sizeProp(),
  } as const,
}).resolve(endCapSizeResolver);

/**
 * RING-ANATOMY / ONE-TAB-STOP — the `glyphRing` end cap.
 *
 * A bare Input.Button is DECORATIVE: the Box rings for it and it takes no
 * tab stop of its own (Stepper carets, Select/Combobox chevrons). Pass
 * `glyphRing` to promote it to the field's SECOND focusable — the Password
 * reveal, the CopyField copy — where it must ring its own GLYPH, not the
 * 44px hit box. A band on the box would double with the Box's composite
 * ring; a band on the glyph is the chip-dismiss recipe
 * (`.mp-chip-dismiss` + `.mp-chip-dismiss-ring`, keyboardFocusRing.ts).
 *
 * It renders a View rather than TButton because TButton swallows a consumer
 * className and pins its own tabIndex, so the ring class never reaches the
 * node that actually receives focus. SearchInput hand-rolled exactly this
 * pair for that reason (fields/SearchInput/index.tsx:348-380) and left a
 * note saying the classes "cannot ride Input.Button until glyphRing" lands.
 * This is that pair made reusable, so the square comes from the size recipe
 * instead of every call site measuring its own.
 */
const InputGlyphButton = styled(View, {
  name: 'InputGlyphButton',
  context: InputContext,
  justifyContent: 'center',
  alignItems: 'center',
  backgroundColor: 'transparent',
  borderWidth: 0,
  borderRadius: 0,
  cursor: 'pointer',
  flexShrink: 0,
  outlineWidth: '0px focus:0px focus-visible:0px',
  variants: {
    touch: { true: {}, false: {} },
    scaleIcon: numberProp(),
    size: sizeProp(),
  } as const,
}).resolve(endCapSizeResolver);

type ButtonRef = ForwardedRef<TamaguiElement>;

const assignRef = (ref: ButtonRef, node: TamaguiElement | null) => {
  if (ref == null) {
    return;
  }
  if ('current' in ref) {
    ref.current = node;
  } else {
    ref(node);
  }
};

// A string/number child is a LABEL, not an icon. `getThemedIcon` treats an
// un-elemented child as a component TYPE and `createElement`s it, so "Scan"
// becomes an invented `<scan>` element that paints nothing; a bare
// string under the glyphRing View is the same category error on native.
const renderGlyphLabel = (
  children: ReactNode,
  paint: string,
  knobProps: ReturnType<typeof useResolvedKnobs>['knobProps'],
) =>
  // oxlint-disable-next-line anti-slop/no-known-value-widening -- ReactNode has no discriminant; only string/number children are labels
  isString(children) || isNumber(children) ? (
    <Text
      {...knobProps.controlType}
      fontFamily={knobProps.body.fontFamily}
      fontWeight={knobProps.body.fontWeight}
      color={paint}
      numberOfLines={1}
      userSelect="none">
      {children}
    </Text>
  ) : null;

const glyphRingClassName = (className: string | undefined) =>
  isWeb ? ['mp-chip-dismiss', className].filter(Boolean).join(' ') : (className ?? undefined);

// Text style keys are dropped: the ring cap is a View, Button's text styles do not apply to it.
type GlyphRingProps = Omit<ComponentProps<typeof InputGlyphButton>, 'className' | keyof TextStylePropsBase> & {
  className: string | undefined;
  tabIndexProp: string | number | undefined;
  hydrationTouch: boolean;
  label: ReactNode;
};

/** A real tab stop: square end-cap that rings the glyph on focus. */
const GlyphRingButton = ({
  ref,
  size,
  className,
  tabIndexProp,
  hydrationTouch,
  label,
  children,
  ...props
}: GlyphRingProps & { ref: ButtonRef }) => {
  // A real tab stop must square off the token it was HANDED, not the
  // knob's: a $2 field inside a $4 knob would otherwise ship a 44px stop
  // on a 32px frame. The picker trigger contract keeps the sub-floor case pressable via the
  // caller's hitSlop, never by inflating the cap.
  // oxlint-disable-next-line typescript/no-base-to-string -- size is a token, number or boolean here; the object member is v3's clause form, which no caller passes for size
  const square = sizeRecipeForToken(String(size), { touch: hydrationTouch }).height;
  const disabled = props.disabled === true;
  if (isWeb) {
    ensureCompositeFocusRing();
  }
  return (
    <InputGlyphButton
      touch={hydrationTouch}
      ref={ref}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View, not a DOM element: `role` maps to the native accessibilityRole too
      role="button"
      size={size}
      height={square}
      width={square}
      // size-recipe-escape: square end-cap; pad lives on Input.Box
      paddingHorizontal={0}
      opacity={disabled ? 0.5 : 1}
      {...props}
      aria-disabled={disabled || undefined}
      tabIndex={Number(tabIndexProp ?? (disabled ? -1 : 0))}
      className={glyphRingClassName(className)}
      data-end-cap={square}>
      <View
        className={isWeb ? 'mp-chip-dismiss-ring' : undefined}
        alignItems="center"
        justifyContent="center">
        {label ?? children}
      </View>
    </InputGlyphButton>
  );
};

const InputButtonImpl = createStyledHOC(
  InputButton,
  (buttonProps: StyledHOCProps<typeof InputButton, { glyphRing?: boolean }>, ref) => {
    const {
      children,
      color: colorProp,
      glyphRing,
      size: sizeOverride,
      tabIndex: tabIndexProp,
      className,
      ...props
    } = buttonProps;
    const { size: contextSize, color: contextColor } = InputContext.useStyledContext();
    const hydrationTouch = useTouchSurface();
    const { knobProps } = useResolvedKnobs();
    const theme = useTheme();
    const size = sizeOverride ?? contextSize;
    // oxlint-disable-next-line anti-slop/no-known-value-widening -- colorProp is a string token or a v3 clause object; the shared guard takes unknown
    const paint = resolveGlyphPaint(theme, isString(colorProp) ? colorProp : contextColor);
    const getThemedIcon = useGetThemedIcon({
      size: knobProps.controlIcon.width,
      color: paint,
    });
    const textChild = renderGlyphLabel(children, paint, knobProps);
    const decorativeRef = useCallback(
      (node: TamaguiElement | null) => {
        // Tamagui 2.7.6 Button stamps tabIndex=0 after consumer props.
        // Correct the host at hydration; decorative caps share the field stop.
        if (isWeb && node && 'tabIndex' in node) {
          node.tabIndex = Number(tabIndexProp ?? -1);
        }
        assignRef(ref, node);
      },
      [ref, tabIndexProp],
    );

    if (glyphRing) {
      return (
        <GlyphRingButton
          ref={ref}
          size={size}
          className={className}
          tabIndexProp={tabIndexProp}
          hydrationTouch={hydrationTouch}
          label={textChild}
          {...props}>
          {children}
        </GlyphRingButton>
      );
    }

    const square = knobProps.control.height;
    return (
      <InputButton
        touch={hydrationTouch}
        ref={decorativeRef}
        size={size}
        height={square}
        width={square}
        // size-recipe-escape: square end-cap; pad lives on Input.Box
        paddingHorizontal={0}
        color={paint}
        // The decorative cap is not a tab stop. tabIndex alone is not
        // enough — TButton re-derives focusability and stamps tabindex="0".
        tabIndex={-1}
        className={className}
        data-end-cap={square}
        {...props}>
        {textChild ?? getThemedIcon(children)}
      </InputButton>
    );
  },
);

// ---------------------------------------------------------------------------
// Input.Icon
// ---------------------------------------------------------------------------

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const InputIconFrame = styled(View, {
  name: 'InputIconFrame',
  justifyContent: 'center',
  alignItems: 'center',
  context: InputContext,

  variants: {
    touch: { true: {}, false: {} },
    scaleIcon: numberProp(),
    size: sizeProp(),
    adornment: {
      leading: {},
      trailing: {},
    },
  } as const,
}).resolve(iconSizeResolver);

const InputIcon = createStyledHOC(
  InputIconFrame,
  (
    iconProps: StyledHOCProps<
      typeof InputIconFrame,
      {
        scaleIcon?: number;
        color?: string;
        adornment?: 'leading' | 'trailing';
      }
    >,
    ref,
  ) => {
    // oxlint-disable-next-line typescript/no-unsafe-assignment -- tamagui types styled-component `children` as any
    const { children, color: colorProp, scaleIcon: scaleIconProp, ...props } = iconProps;
    const hydrationTouch = useTouchSurface();
    const { size, color: contextColor, scaleIcon } = InputContext.useStyledContext();
    const { knobProps } = useResolvedKnobs();
    const resolvedScaleIcon = scaleIconProp ?? scaleIcon;

    const theme = useTheme();
    const rawColor = colorProp ?? contextColor;
    // .val, not .get("web") — the web getter is undefined on native and
    // leaves Phosphor black in dark mode.
    const color = String(
      getVariable(resolveGlyphPaint(theme, rawColor === undefined || rawColor === '' ? 'borderColor' : rawColor)),
    );
    const iconSize = knobProps.controlIcon.width * resolvedScaleIcon;

    const getThemedIcon = useGetThemedIcon({ size: iconSize, color });
    return (
      <InputIconFrame
        touch={hydrationTouch}
        ref={ref}
        size={size}
        {...knobProps.controlIcon}
        width={iconSize}
        height={iconSize}
        {...props}>
        {getThemedIcon(children)}
      </InputIconFrame>
    );
  },
);

// ---------------------------------------------------------------------------
// Input (root container — provides context, manages theme on error)
// ---------------------------------------------------------------------------

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const InputContainerFrame = styled(View, {
  name: 'InputContainerFrame',
  context: InputContext,
  flexDirection: 'column',

  variants: {
    touch: { true: {}, false: {} },
    // Size is shared with the child parts; layout spacing belongs to space.
    size: sizeProp(),
    // Shared with the child parts through context; the container paints no ink.
    color: styled.dynamic<string>(),
    scaleIcon: numberProp(),
    gapScale: numberProp(),
  } as const,

  defaultVariants: {
    size: '4',
  },
});

const InputContainerImpl = createStyledHOC(InputContainerFrame, (props, forwardedRef) => {
  const hydrationTouch = useTouchSurface();
  const { knobProps } = useResolvedKnobs();
  const inTableCell = useIsInTableCell();
  return (
    <InputContainerFrame
      touch={hydrationTouch}
      ref={forwardedRef}
      size={knobProps.sizeToken}
      {...knobProps.body}
      {...knobProps.gap}
      // Inside a table cell the field root must adopt
      // the cell width — the raw web <input> carries an intrinsic width that
      // otherwise floors the whole column at ~200px and lays out past the
      // cell clip box (measured 109.8px past on the stepper columns).
      {...(inTableCell ? { maxWidth: '100%' as const, minWidth: 0 } : undefined)}
      {...props}
    />
  );
});

// ---------------------------------------------------------------------------
// Input.Label
// ---------------------------------------------------------------------------

const InputLabelFrame = styled(Label, {
  context: InputContext,
  variants: {
    touch: { true: {}, false: {} },
    scaleIcon: numberProp(),
    size: getFontSized,
  } as const,
});

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const InputLabel = createStyledHOC(InputLabelFrame, (props, ref) => {
  const { knobProps } = useResolvedKnobs();
  return (
    <InputLabelFrame
      ref={ref}
      {...knobProps.body}
      color={knobProps.textAccentColor}
      {...props}
    />
  );
});

// ---------------------------------------------------------------------------
// Input.Info  (helper / error text)
// ---------------------------------------------------------------------------

/** Helper text runs at 80% of the font ramp entry (a Variable). */
const scaledFontValue = (entry: { val: number } | undefined): number => Number(entry?.val) * 0.8;

const InputInfoFrame = styled(Text, {
  context: InputContext,
  color: formCommonColors.text,

  variants: {
    touch: { true: {}, false: {} },
    scaleIcon: numberProp(),
    size: styled.dynamic<FontSizeTokens>((val, { font }) => {
      if (!font) {
        return {};
      }
      // SAFETY: GenericFont.weight is a `$n` -> weight table at runtime; the app's font config types it as never
      const weightTable = font.weight as { '2'?: ComponentProps<typeof Text>['fontWeight'] } | undefined;
      // v2 `$true` reached here as the boolean; the font tables key it as the string.
      const key = String(val);
      return {
        fontSize: scaledFontValue(font.size[key]),
        lineHeight: `${scaledFontValue(font.lineHeight?.[key])}px`,
        fontWeight: weightTable?.['2'],
        letterSpacing: font.letterSpacing?.[key],
        textTransform: font.transform?.[key],
        fontStyle: font.style?.[key],
      };
    }),
  } as const,
});

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const InputInfo = createStyledHOC(InputInfoFrame, (props, ref) => {
  const { knobProps } = useResolvedKnobs();
  return (
    <InputInfoFrame
      ref={ref}
      {...knobProps.body}
      {...props}
    />
  );
});

/**
 * Caption under the control: one reserved message slot (STABLE GROUND).
 * The validation error replaces the helper in place — never a
 * second line — so surfacing an error shifts no layout. Matches FieldLayout.
 */
export const InputFieldMeta = ({
  helperText,
  displayError,
}: {
  helperText?: string;
  displayError?: string | boolean;
}) => {
  const errorMessage = isString(displayError) && displayError.length > 0 ? displayError : undefined;
  if (errorMessage !== undefined) {
    return (
      <InputInfo
        color={formCommonColors.error}
        role="alert"
        aria-live="polite">
        {errorMessage}
      </InputInfo>
    );
  }
  if (helperText === undefined || helperText === '') {
    return null;
  }
  return <InputInfo>{helperText}</InputInfo>;
};

// ---------------------------------------------------------------------------
// Input.XGroup
// ---------------------------------------------------------------------------

const InputXGroup = styled(XGroup, {
  context: InputContext,

  variants: {
    touch: { true: {}, false: {} },
    scaleIcon: numberProp(),
    size: sizeProp(),
  } as const,
});

// ---------------------------------------------------------------------------
// FocusWiredTextArea – reusable ThemedTextArea that syncs focus to FocusContext
// ---------------------------------------------------------------------------

type TamaguiTextAreaProps = ComponentProps<typeof ThemedTextArea>;

export const FocusWiredTextArea = (props: TamaguiTextAreaProps & { innerRef?: TamaguiTextAreaProps['ref'] }) => {
  const { setFocused } = FocusContext.useStyledContext();
  const { innerRef, onFocus, onBlur, className, 'aria-describedby': describedByProp, ...rest } = props;
  const fieldDescribedBy = useFieldDescribedBy();
  const nativeA11yProps = useNativeFieldA11yProps();
  const describedBy = [fieldDescribedBy, describedByProp].filter(Boolean).join(' ');
  if (isWeb) {
    ensureInputPartsFocusRing();
  }
  // The inner <textarea> never paints a ring. Same lock as Input.Area —
  // Box carries the ring; plain outline:none after `{...rest}` replaces any
  // consumer focus clause, so no state can put the ring back on the field.
  const killInnerRing = {
    ...webAreaAttrs(className),
    ...AREA_NO_OUTLINE,
  };
  return (
    <View
      flex={1}
      minWidth={0}>
      <ThemedTextArea
        aria-describedby={describedBy === '' ? undefined : describedBy}
        aria-multiline="true"
        {...nativeA11yProps}
        ref={innerRef}
        width="100%"
        {...rest}
        {...killInnerRing}
        onFocus={(e: FocusEvent<HTMLInputElement>) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e: FocusEvent<HTMLInputElement>) => {
          setFocused(false);
          onBlur?.(e);
        }}
      />
    </View>
  );
};

// ---------------------------------------------------------------------------
// Compound component
// ---------------------------------------------------------------------------

const InputCompound = Object.assign(InputContainerImpl, {
  Box: InputGroupImpl,
  Area: InputAreaImpl,
  TextArea: FocusWiredTextArea,
  Section: InputSection,
  Button: InputButtonImpl,
  Icon: InputIcon,
  Info: InputInfo,
  Meta: InputFieldMeta,
  Label: InputLabel,
  XGroup: Object.assign(InputXGroup, { Item: XGroup.Item }),
});

// oxlint-disable-next-line react-doctor/only-export-components -- InputParts is a shared parts module: field components import these contexts, frames and helpers alongside the components
export const Input = InputCompound;
