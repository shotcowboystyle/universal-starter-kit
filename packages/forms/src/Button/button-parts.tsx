/* oxlint-disable react-doctor/only-export-components -- Button parts module: the Button component imports these helpers and the disabled-reason wrapper from here */
import {
  MIN_PRESS_TARGET,
  ensureFocusVisibleRing,
  pressTargetHitSlop,
  radiusClassProps,
  solidButtonIntents,
  solidPaletteThemes,
} from '@repo/theme';
import type { SizeRecipeRadiusStop, resolveControlRadius, useAccentOnSurface, useResolvedKnobs } from '@repo/theme';
import type { SizeTokens } from '@tamagui/web';
import { Store, useSelector } from '@tanstack/react-store';
import { createElement, isValidElement, useCallback, useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { SizableText, View, XStack, YStack, isWeb } from 'tamagui';
import type { ButtonProps as TamaguiButtonProps } from 'tamagui';

import { getFormSubmission } from '../Form/submission-controller';
import { formButtonColors, formCommonColors } from '../shared/color-ramps';
import { pressSlopProps } from '../shared/press-slop-props';
import { useFormField } from '../shared/utils';
import type { AnyFormApi } from '../types';

type GestureResponderEvent = Parameters<NonNullable<TamaguiButtonProps['onPress']>>[0];

export const isNumber = <T,>(value: T): value is T & number => typeof value === 'number';

const isString = (value: unknown): value is string => typeof value === 'string';

export const hasText = (value: string | undefined): value is string => value !== undefined && value !== '';

export type IconLike = ReactNode | ComponentType<{ size?: number }>;

/** Many call sites pass Phosphor `Icon` (component) instead of `<Icon />`. */
type IconComponent = ComponentType<{ size?: number }>;

type Knobs = ReturnType<typeof useResolvedKnobs>;
type KnobProps = Knobs['knobProps'];
type PaintedRadius = ReturnType<typeof resolveControlRadius>;
type HostScoped = ReturnType<typeof hostScopedWith>;

interface ThemeToken {
  val?: string;
}

export type ThemeTokens = Readonly<Record<string, ThemeToken | undefined>>;

export const BACKGROUND_TOKEN = 'background';
export const BACKGROUND_HOVER_TOKEN = 'backgroundHover';
export const BACKGROUND_PRESS_TOKEN = 'backgroundPress';

const textAccentLow = {
  default: formButtonColors.textLow.base,
  hover: formButtonColors.textLow.hover,
  press: formButtonColors.textLow.active,
} as const;

/** Plain function components, or memo/forwardRef objects (identified by their `$$typeof` tag). */
const isIconComponent = (icon: IconLike): icon is IconComponent => {
  if (typeof icon === 'function') {
    return true;
  }
  return typeof icon === 'object' && icon !== null && '$$typeof' in icon;
};

const normalizeButtonIcon = (icon: IconLike | undefined, iconSize: number): ReactNode => {
  if (icon == null || icon === false) {
    return null;
  }
  if (isValidElement(icon)) {
    return icon;
  }
  if (isIconComponent(icon)) {
    return createElement(icon, { size: iconSize });
  }
  return icon;
};

export const renderButtonIcons = (icon: IconLike | undefined, iconAfter: IconLike | undefined, iconSize: number) => {
  const hasIconStart = Boolean(icon);
  const hasIconEnd = Boolean(iconAfter);
  return {
    hasIcon: hasIconStart || hasIconEnd,
    iconElement: hasIconStart ? <View flexShrink={0}>{normalizeButtonIcon(icon, iconSize)}</View> : null,
    iconAfterElement: hasIconEnd ? <View flexShrink={0}>{normalizeButtonIcon(iconAfter, iconSize)}</View> : null,
  };
};

/** The v2 `themeableVariants.circular` box: a circle the size token wide, no padding. */
const CIRCULAR_RADIUS = 100_000;
export const circularGeometry = (px: number) => ({
  borderRadius: CIRCULAR_RADIUS,
  padding: 0,
  width: px,
  height: px,
  maxWidth: px,
  maxHeight: px,
  minWidth: px,
  minHeight: px,
});

/** Circular tokens below 44 need an explicit box floor; hitSlop covers native/touch leftovers. */
const circularFloorFor = (tokenPx: number) =>
  tokenPx < MIN_PRESS_TARGET
    ? {
        width: MIN_PRESS_TARGET,
        height: MIN_PRESS_TARGET,
        minWidth: MIN_PRESS_TARGET,
        minHeight: MIN_PRESS_TARGET,
        maxWidth: MIN_PRESS_TARGET,
        maxHeight: MIN_PRESS_TARGET,
        hitSlop: pressTargetHitSlop(tokenPx),
      }
    : { minWidth: MIN_PRESS_TARGET, minHeight: MIN_PRESS_TARGET };

const hoverFillFor = (selectedFill: boolean, outlined: boolean) => {
  if (selectedFill) {
    return outlined ? BACKGROUND_HOVER_TOKEN : BACKGROUND_PRESS_TOKEN;
  }
  return outlined ? 'transparent' : BACKGROUND_HOVER_TOKEN;
};

const selectedRestFillFor = (outlined: boolean) => (outlined ? BACKGROUND_TOKEN : BACKGROUND_PRESS_TOKEN);

export const resolveFills = (selectedFill: boolean, outlined: boolean) => ({
  hoverFill: hoverFillFor(selectedFill, outlined),
  pressFill: !selectedFill && outlined ? 'transparent' : BACKGROUND_PRESS_TOKEN,
  restFill: selectedFill ? selectedRestFillFor(outlined) : undefined,
});

type Fills = ReturnType<typeof resolveFills>;

const lowAccentInk = (pressing: boolean, hovering: boolean) => {
  if (pressing) {
    return textAccentLow.press;
  }
  return hovering ? textAccentLow.hover : textAccentLow.default;
};

type ButtonDimension = TamaguiButtonProps['height'];
type ButtonPadding = TamaguiButtonProps['paddingHorizontal'];

const numericSizeFragment = (height: ButtonDimension, padX: ButtonPadding) => ({
  ...(isNumber(height) ? { height } : undefined),
  ...(isNumber(padX) ? { paddingHorizontal: padX } : undefined),
});

const passthroughSizeFragment = (height: ButtonDimension, padX: ButtonPadding) => ({
  ...(!isNumber(height) && height != null ? { height } : undefined),
  ...(!isNumber(padX) && padX != null ? { paddingHorizontal: padX } : undefined),
});

/** Numeric height/padding only apply with an explicit escape; non-numeric ones always pass through. */
export const resolveSizeOverrides = (
  height: ButtonDimension,
  paddingHorizontal: ButtonPadding,
  sizeRecipeEscape: string | undefined,
) => {
  const escaped = sizeRecipeEscape !== undefined && sizeRecipeEscape.trim().length > 0;
  return {
    sizeRecipeEscapeOverride: escaped ? numericSizeFragment(height, paddingHorizontal) : undefined,
    passthroughSizeProps: passthroughSizeFragment(height, paddingHorizontal),
  };
};

/** Hover/press tracking, only wired to the frame for low-accent text. */
export const useHoverPress = () => {
  const [hovering, setHovering] = useState(false);
  const [pressing, setPressing] = useState(false);
  const handlePressIn = useCallback(() => {
    setPressing(true);
    if (isWeb) {
      const up = () => {
        setPressing(false);
      };
      document.addEventListener('pointerup', up, { once: true });
    }
  }, []);
  const handlePressOut = useCallback(() => {
    setPressing(false);
  }, []);
  return {
    hovering,
    pressing,
    lowAccentHandlers: {
      onHoverIn: () => {
        setHovering(true);
      },
      onHoverOut: () => {
        setHovering(false);
      },
      onPressIn: handlePressIn,
      onPressOut: handlePressOut,
    },
  };
};

export const createPressHandler =
  ({
    isDisabled,
    action,
    form,
    onPress,
  }: {
    isDisabled: boolean;
    action: 'submit' | 'reset' | undefined;
    form: AnyFormApi | undefined;
    onPress: ((e: GestureResponderEvent) => void) | null | undefined;
  }) =>
  (e: GestureResponderEvent) => {
    // Explained disable keeps the frame press-able (aria-disabled, focusable)
    // so the activation guard lives here, not in pointerEvents.
    if (isDisabled) {
      return;
    }
    if (action === 'submit' && form) {
      void getFormSubmission(form).submit();
    }
    if (action === 'reset' && form) {
      getFormSubmission(form).clearError();
      form.reset();
    }
    onPress?.(e);
  };

// Axiom 12 LEGIBLE FLOOR: the frame is a div[role=button], which gets no
// native Enter/Space activation. Synthesize a real click so activation
// bubbles exactly like a pointer press (composed asChild triggers included).
export const createKeyDownHandler =
  ({ isDisabled, onKeyDown }: { isDisabled: boolean; onKeyDown: unknown }) =>
  (e: KeyboardEvent) => {
    // SAFETY: the frame only receives React keyboard events on web, which carry the same key/repeat/defaultPrevented fields the DOM event does.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- tamagui types onKeyDown with React's event; this handler is typed with the DOM event it actually dispatches
    (onKeyDown as ((e: KeyboardEvent) => void) | undefined)?.(e);
    if (e.defaultPrevented || e.repeat) {
      return;
    }
    if (e.key !== 'Enter' && e.key !== ' ') {
      return;
    }
    // Stop Space scroll / double native synthesis.
    e.preventDefault();
    if (isDisabled) {
      return;
    }
    const frame = e.currentTarget;
    if (frame instanceof HTMLElement) {
      frame.click();
    }
  };

export const hostScopedWith =
  (theme: ThemeTokens) =>
  <T extends object>(fragment: T): T =>
    // SAFETY: only string values that name a `$token` are swapped for their resolved paint; every key is kept, so the result has the same shape as the input.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- fromEntries erases the key types of the mapped fragment
    Object.fromEntries(
      Object.entries(fragment).map(([key, value]) => [key, isString(value) ? (theme[value]?.val ?? value) : value]),
    ) as T;

/**
 * A solid-palette theme has no wash tier, so the wash and its ink come from
 * the host scope. Solid-intent ramps keep their own wash, where `$color11`
 * misses 4.5:1 (light warning 4.48, success 4.27) and the hue's `$color12`
 * text step clears it.
 */
export const resolveDisabledPaint = ({
  isDisabled,
  themeKey,
  disabledState,
  hostScoped,
}: {
  isDisabled: boolean;
  themeKey: string | undefined;
  disabledState: Knobs['disabledState'];
  hostScoped: HostScoped;
}) => {
  const { surfaceKnobProps, textKnobProps } = disabledState;
  const washOnHost = isDisabled && themeKey !== undefined && solidPaletteThemes.has(themeKey);
  const solidIntentInk = themeKey !== undefined && solidButtonIntents.has(themeKey) && Boolean(textKnobProps.color);
  const solidIntentDisabledText = solidIntentInk ? { ...textKnobProps, color: 'color12' } : undefined;
  return {
    disabledSurface: washOnHost ? hostScoped(surfaceKnobProps) : surfaceKnobProps,
    disabledText: washOnHost ? hostScoped(textKnobProps) : (solidIntentDisabledText ?? textKnobProps),
  };
};

/**
 * Label ink: an explicit text-accent ink wins (host-scoped on a solid
 * palette); otherwise an outlined intent frame re-anchors the label to its
 * readable text tier (a solid-palette theme has none, so it takes the host's).
 */
export const resolveLabelInk = ({
  outlined,
  themeKey,
  textAccent,
  pressing,
  hovering,
  hostAccentInk,
  hostScoped,
}: {
  outlined: boolean;
  themeKey: string | undefined;
  textAccent: KnobProps['textAccent'];
  pressing: boolean;
  hovering: boolean;
  hostAccentInk: ReturnType<typeof useAccentOnSurface>;
  hostScoped: HostScoped;
}) => {
  const isLow = textAccent === 'low';
  const mediumInk = textAccent === 'medium' ? formCommonColors.text : undefined;
  const textColor = isLow ? lowAccentInk(pressing, hovering) : mediumInk;
  const outlinedIntentInk = outlined && themeKey !== undefined && solidButtonIntents.has(themeKey);
  const outlinedOnHost = outlined && themeKey !== undefined && solidPaletteThemes.has(themeKey);
  const intentInk = outlinedIntentInk ? 'color11' : undefined;
  const outlinedInk = outlinedOnHost ? hostAccentInk : intentInk;
  const textColorFragment = outlinedOnHost ? hostScoped({ color: textColor }) : { color: textColor };
  const outlinedInkFragment = hasText(outlinedInk) ? { color: outlinedInk } : undefined;
  return {
    isLow,
    outlinedInkFragment,
    labelColorFragment: textColor === undefined ? outlinedInkFragment : textColorFragment,
  };
};

export const createLabelRenderer = ({
  knobProps,
  nested,
  fontSize,
  labelColorFragment,
  isDisabled,
  disabledText,
}: {
  knobProps: KnobProps;
  nested: boolean;
  fontSize: number;
  labelColorFragment: ReturnType<typeof resolveLabelInk>['labelColorFragment'];
  isDisabled: boolean;
  disabledText: object;
}) =>
  function renderLabelText(label: string | number, key?: string) {
    return (
      <SizableText
        key={key}
        userSelect="none"
        flexGrow={0}
        flexShrink={1}
        textOverflow="ellipsis"
        whiteSpace="nowrap"
        overflow="hidden"
        {...knobProps.body}
        {...(nested ? knobProps.label : { fontSize })}
        {...labelColorFragment}
        // On the washed disabled chrome the label leaves the on-fill
        // foreground for the wash's AA ink (keepLabel keeps >=4.5:1).
        {...(isDisabled ? disabledText : undefined)}
        // Boards measure ink.weight on the TEXT NODE, never the frame. The
        // prop is restated after the spreads because SizableText's size
        // variant otherwise leaks 500/600 over it (a literal 400
        // here pinned the label and swallowed the fontWeight knob).
        fontWeight={knobProps.body.fontWeight}
        transition={knobProps.transition}>
        {label}
      </SizableText>
    );
  };

const nestedFloorProps = (visualPx: number, isCircular: boolean) => ({
  height: visualPx,
  minHeight: visualPx,
  maxHeight: visualPx,
  ...(isCircular
    ? {
        width: visualPx,
        minWidth: visualPx,
        maxWidth: visualPx,
        borderRadius: 100_000,
      }
    : undefined),
  'data-nested-px': String(visualPx),
  ...pressSlopProps(visualPx, true),
});

/**
 * Press-target floor props. Circular tokens below 44 need an explicit box
 * floor (circular variant also sets maxWidth/maxHeight to the token); nested
 * circulars skip it - they paint nestedControl and restore press with slop.
 * Page-level toolbar wells keep the 44px painted floor.
 */
export const resolveFloor = ({
  nested,
  isCircular,
  grouped,
  visualPx,
  circularTokenPx,
}: {
  nested: boolean;
  isCircular: boolean;
  grouped: boolean;
  visualPx: number;
  circularTokenPx: number;
}) => {
  const circularPressFloor = isCircular ? circularFloorFor(circularTokenPx) : undefined;
  const pageSlop = !nested && !isCircular && !grouped ? pressSlopProps(visualPx, true) : undefined;
  return {
    floorProps: nested ? nestedFloorProps(visualPx, isCircular) : (circularPressFloor ?? pageSlop),
    buttonHeightPx: nested || !isCircular ? visualPx : Math.max(circularTokenPx, MIN_PRESS_TARGET),
  };
};

export interface FrameContext {
  knobProps: KnobProps;
  control: Knobs['control'];
  text: Knobs['text'];
  radiusStop: SizeRecipeRadiusStop | undefined;
  paintedRadius: PaintedRadius;
  fills: Fills;
  size: SizeTokens | number | undefined;
  padX: number;
  visualPx: number;
  buttonHeightPx: number;
  gap: number | string | undefined;
  nested: boolean;
  isCircular: boolean;
  /** px of the size token a page circle is drawn at. */
  circularTokenPx: number;
  grouped: boolean;
  outlined: boolean;
  isLow: boolean;
  isDisabled: boolean;
  explainedDisable: boolean;
  selectedFill: boolean;
  densityTight: boolean;
  chromeless: boolean | 'all' | undefined;
  disabledSurface: object;
  disabledText: object;
  outlinedInkFragment: { color: string } | undefined;
  disabledState: Knobs['disabledState'];
  pageOutlineColor: string | undefined;
  tabIndex: TamaguiButtonProps['tabIndex'];
  role: string | undefined;
  lowHandlers: object;
  onPress: (e: GestureResponderEvent) => void;
  webKeyDownProps: { onKeyDown: () => void };
}

const interactionStyle = (
  ctx: FrameContext,
  fill: string,
  borderColor: string,
  knobs: readonly [object | undefined, object | undefined],
  forceFill: boolean,
) => ({
  backgroundColor: fill,
  ...(ctx.outlined && !ctx.selectedFill ? { borderColor } : undefined),
  ...knobs[0],
  ...knobs[1],
  ...(forceFill ? { backgroundColor: fill } : undefined),
});

const hoverKnobs = ({ control, text }: FrameContext) => [control.hoverKnobProps, text.hoverKnobProps] as const;
const pressKnobs = ({ control, text }: FrameContext) => [control.pressKnobProps, text.pressKnobProps] as const;

/** Radius, border and paint variants of the frame. */
const frameSkin = (ctx: FrameContext) => {
  const { knobProps, radiusStop, paintedRadius, outlined, selectedFill, isCircular, nested } = ctx;
  const flatRadius = radiusStop === 'medium' || radiusStop == null;
  return {
    transition: knobProps.transition,
    ...knobProps.borderRadius,
    ...(flatRadius ? { borderRadius: paintedRadius.radius } : undefined),
    borderWidth: knobProps.borderRadius.borderWidth,
    // The borderRadius knob fragment carries `$borderColor` for
    // bordered chrome, but a filled Button's edge is transparent by contract
    // (reference §6.1) — same-width invisible border keeps filled and
    // outlined boxes identical without the filled one showing a ring.
    borderColor: outlined ? 'borderColor' : 'transparent',
    ...(ctx.chromeless === undefined || ctx.chromeless === false ? knobProps.elevationChrome : undefined),
    elevation: knobProps.elevation,
    // The frame's `outlined` variant declares only a `true` branch, so a
    // literal `false` is not consumed and React receives it as a DOM
    // attribute ("Received `false` for a non-boolean attribute").
    outlined: outlined ? true : undefined,
    circular: !nested && isCircular ? true : undefined,
    // v3 call-site props beat the frame's circular resolver, so the knob
    // radius above would square the circle off; paint the circle here, where
    // the v2 variant expanded.
    ...(!nested && isCircular ? circularGeometry(ctx.circularTokenPx) : undefined),
    chromeless: selectedFill ? false : ctx.chromeless,
    selected: selectedFill || undefined,
    ...(hasText(ctx.fills.restFill) ? { backgroundColor: ctx.fills.restFill } : undefined),
  };
};

/** Size, padding and height of the frame. */
const frameSizing = (ctx: FrameContext) =>
  !ctx.isCircular || ctx.nested
    ? {
        // A nested circle skips the circular geometry, which is
        // what zeroes a page circle's padding; padX inside its fixed
        // nestedControl box leaves the label 0px and widens the circle
        // into a pill.
        paddingHorizontal: ctx.isCircular ? 0 : ctx.padX,
        height: ctx.visualPx,
        minHeight: ctx.visualPx,
      }
    : undefined;

/** Geometry and paint of the frame: radius, border, size, fills and padding. */
const frameGeometry = (ctx: FrameContext) => ({
  // An explained disable is aria-disabled (focusable, press
  // swallowed in handlePress) instead of a natively disabled dead end.
  disabled: ctx.explainedDisable ? false : ctx.isDisabled,
  opacity: 1,
  size: ctx.size,
  ...frameSkin(ctx),
  ...frameSizing(ctx),
});

/** Ink, hover/press/focus styles, press wiring and gap. */
const frameInteraction = (ctx: FrameContext) => {
  const { fills, selectedFill } = ctx;
  return {
    // Solid-intent sub-themes carry the on-fill foreground as `$color`;
    // outlined frames sit on the page, so re-anchor inherited
    // text/icon color (currentColor) to the hue's readable text tier.
    ...ctx.outlinedInkFragment,
    // DISABLED-VISIBLE: keepLabel washes the chrome (muted fill/
    // border) while label/glyphs re-anchor to the lowest AA text tier
    // (`color` inherits into currentColor icons); dimWhole dims the
    // button as its own assembly.
    ...(ctx.isDisabled
      ? { ...ctx.disabledSurface, ...ctx.disabledText, ...ctx.disabledState.assemblyKnobProps }
      : undefined),
    ...(ctx.isLow ? ctx.lowHandlers : undefined),
    hoverStyle: interactionStyle(ctx, fills.hoverFill, 'borderColorHover', hoverKnobs(ctx), selectedFill),
    pressStyle: interactionStyle(ctx, fills.pressFill, 'borderColorPress', pressKnobs(ctx), selectedFill),
    focusStyle: { outlineWidth: 0 },
    // House keyboard ring (≥2px `$outlineColor`) on the whole painted frame.
    // Parent-scope `$outlineColor` literal: intent buttons re-theme the frame,
    // and those sub-themes derive a ring for their own inverted surfaces —
    // invisible on the page the ring actually draws on.
    focusVisibleStyle: ensureFocusVisibleRing({
      ...ctx.control.focusVisibleKnobProps,
      ...(hasText(ctx.pageOutlineColor) ? { outlineColor: ctx.pageOutlineColor } : undefined),
    }),
    onPress: ctx.onPress,
    ...(isWeb ? ctx.webKeyDownProps : undefined),
    ...(ctx.tabIndex == null ? undefined : { tabIndex: ctx.tabIndex }),
    gap: ctx.gap,
  };
};

/** Frame props that sit BEFORE the consumer `{...props}` spread. */
export const frameDefaults = (ctx: FrameContext) => ({ ...frameGeometry(ctx), ...frameInteraction(ctx) });

const selectedOverride = (ctx: FrameContext) =>
  ctx.selectedFill && !ctx.isDisabled
    ? {
        backgroundColor: ctx.fills.restFill,
        hoverStyle: interactionStyle(ctx, ctx.fills.hoverFill, '', hoverKnobs(ctx), true),
        pressStyle: interactionStyle(ctx, ctx.fills.pressFill, '', pressKnobs(ctx), true),
      }
    : undefined;

const explainedDisableProps = (ctx: FrameContext, reasonId: string | undefined, disabledReason: string | undefined) => {
  const washedFill = ctx.outlined ? 'transparent' : BACKGROUND_TOKEN;
  return {
    // No `title`: hover-only reveals are banned on disabled controls —
    // the reason renders as visible adjacent text.
    'aria-disabled': true,
    ...(isWeb ? { 'aria-describedby': reasonId } : { accessibilityHint: disabledReason }),
    cursor: 'not-allowed' as const,
    // Hover/press keep the washed chrome — an aria-disabled
    // control must not light up like a pressable one.
    hoverStyle: { backgroundColor: washedFill, ...ctx.disabledSurface },
    pressStyle: { backgroundColor: washedFill, ...ctx.disabledSurface },
    'data-mp-disabled-explained': 'true',
  };
};

const groupedProps = {
  borderWidth: 0,
  borderRadius: 0,
  // oxlint-disable-next-line sonarjs/no-undefined-assignment -- must override the knob elevation set earlier on the frame; omitting the key would keep it
  elevation: undefined,
  height: '100%' as const,
};

/** Frame props that sit AFTER `{...props}`: state & group contracts, not restylable chrome. */
export const frameContracts = (
  ctx: FrameContext,
  disabledReason: string | undefined,
  reasonId: string | undefined,
) => ({
  ...selectedOverride(ctx),
  ...(ctx.isCircular && !ctx.grouped ? radiusClassProps('R-IDENTITY', 'circular Button') : undefined),
  ...(ctx.explainedDisable ? explainedDisableProps(ctx, reasonId, disabledReason) : undefined),
  ...(ctx.grouped ? groupedProps : undefined),
  ...(ctx.role === undefined ? undefined : { 'data-mp-action-role': ctx.role }),
  'data-mp-button-height': String(ctx.buttonHeightPx),
  'data-mp-density': ctx.densityTight ? 'compact' : 'comfortable',
  ...(ctx.selectedFill ? { 'aria-pressed': true, 'data-mp-selected': 'true' } : undefined),
});

const dummyStore = new Store({ isValid: true });

/** The submit/reset target form (only when an `action` is set) and its validity. */
export const useButtonForm = (action: 'submit' | 'reset' | undefined, form: AnyFormApi | undefined) => {
  const { resolvedForm: formFromHook } = useFormField({ form });
  const resolvedForm = action ? formFromHook : undefined;
  const isValid = useSelector(resolvedForm?.store ?? dummyStore, (s) => s.isValid ?? true);
  return { resolvedForm, isValid };
};

/** '' behaves like no theme: it is not a real theme name. */
export const resolveThemeKey = (theme: string | null | undefined, intent: string | undefined) => {
  const activeThemeName = theme ?? intent;
  return hasText(activeThemeName) ? activeThemeName : undefined;
};

/**
 * Whether `aria-pressed` selects the button. Read as unknown: app tsconfigs resolve Tamagui's prop types
 * without the aria index (TS7053); the value is only compared against literals.
 */
// oxlint-disable-next-line anti-slop/no-object-parameters -- reads an aria prop that some app tsconfigs' Tamagui typings do not declare
export const ariaPressedSelects = (props: object): true | undefined => {
  const pressed: unknown = 'aria-pressed' in props ? props['aria-pressed'] : undefined;
  return pressed === true || pressed === 'true' ? true : undefined;
};

/**
 * Explain affordance: visible reason adjacent to the control — discoverable
 * by pointer, touch, keyboard, and SR (aria-describedby) without any hover
 * interaction (Axiom 12). "below" stacks (forms); "inline" keeps toolbar rows
 * on one shared control line. The reason stays OUTSIDE the intent Theme: it is
 * T-HELPER copy on the host surface.
 */
export const ButtonDisabledReason = ({
  placement,
  reasonId,
  reason,
  children,
}: {
  placement: 'below' | 'inline';
  reasonId: string | undefined;
  reason: string | undefined;
  children: ReactNode;
}) => {
  const reasonText = (
    <SizableText
      id={reasonId}
      size="2"
      color={formCommonColors.muted}
      flexShrink={1}
      data-mp-disabled-reason="true">
      {reason}
    </SizableText>
  );
  return placement === 'inline' ? (
    <XStack
      gap="2"
      alignItems="center"
      flexShrink={1}
      data-mp-disabled-reason-wrapper="true">
      {children}
      {reasonText}
    </XStack>
  ) : (
    <YStack
      gap="1"
      flexShrink={1}
      data-mp-disabled-reason-wrapper="true">
      {children}
      {reasonText}
    </YStack>
  );
};
