import { wrapBareTextChildren } from '@repo/table-primitives';
import {
  MIN_PRESS_TARGET,
  recipeFamilies,
  resolveControlRadius,
  SIZE_RECIPE_RADIUS_TOKEN_TO_STOP,
  sizeRecipeForToken,
  sizeRecipeFromHeight,
  useAccentOnSurface,
  elevationVariant,
  useResolvedKnobs,
} from '@repo/theme';
import type { SizeRecipe, SizeRecipeFamilyName, SizeRecipeRadiusStop } from '@repo/theme';
import { getSize } from '@tamagui/get-token';
import type { SizeTokens } from '@tamagui/web';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { Button as TamaguiButton, SizableText, View, Theme, getVariableValue, styled, useTheme } from 'tamagui';
import type { GetProps, ButtonProps as TamaguiButtonProps } from 'tamagui';

import { formatActionLabel } from '../action-label';
import { isString } from '../fields/field-helpers';
import { warnBareDisabled, warnPositiveTabIndex, warnSizeRecipeEscape } from '../shared/dev-warn';
import { foldStateLayers } from '../shared/flat-states';
import { useControlGrouped } from '../shared/group-context';
import { Spinner } from '../Spinner';
import type { AnyFormApi } from '../types';

import {
  BACKGROUND_HOVER_TOKEN,
  BACKGROUND_PRESS_TOKEN,
  BACKGROUND_TOKEN,
  ButtonDisabledReason,
  circularGeometry,
  createKeyDownHandler,
  createLabelRenderer,
  createPressHandler,
  frameContracts,
  frameDefaults,
  hostScopedWith,
  isNumber,
  renderButtonIcons,
  resolveDisabledPaint,
  resolveFills,
  resolveFloor,
  resolveLabelInk,
  ariaPressedSelects,
  resolveSizeOverrides,
  resolveThemeKey,
  useButtonForm,
  useHoverPress,
} from './button-parts';
import type { FrameContext, IconLike, ThemeTokens } from './button-parts';

/**
 * Coordinated size recipe (Polaris slim/medium/large, Primer s/m/l, Linear
 * 28/32/40, Spectrum S/M, M3 XS/S). Height, pad, type, icon, gap and radius
 * step together from the size table. The borderRadius knob is an override
 * of painted corners only (`resolveControlRadius`); internal gap keeps the
 * icon and label grouped. Density selects the same-height compact family.
 *
 * GENERATED: Button consumes `recipeFamilies.control` — the
 * handwritten mirror table this file used to carry drifted (md font 13 vs the
 * recipe's 14, lg icon 18 vs 20) and is gone. `fontSize` is the recipe's px
 * number, not a font token.
 */
export type ButtonSizeRecipe = SizeRecipe;

// oxlint-disable-next-line react-doctor/only-export-components -- public recipe table consumed by other packages through this module path
export const buttonSizeRecipes: Record<string, ButtonSizeRecipe> = recipeFamilies.control.recipes;

type ButtonSizeInput = SizeTokens | number | undefined;

// oxlint-disable-next-line react-doctor/only-export-components -- public recipe resolver consumed by other packages through this module path
export const resolveButtonSizeRecipe = (
  size: ButtonSizeInput,
  family: SizeRecipeFamilyName = 'control',
): ButtonSizeRecipe => {
  // Arbitrary numeric height: derive pad/font/icon/gap in ratio (the
  // non-enumerable escape the recipe reserves for `sizeRecipeFromHeight`).
  if (isNumber(size)) {
    return sizeRecipeFromHeight(size, recipeFamilies[family]?.ratios);
  }
  return sizeRecipeForToken(size == null ? 'true' : String(size), { family });
};

/**
 * Density selects the recipe FAMILY, it does not subtract from the recipe:
 * control -> controlCompact, same heights, tighter ratios.
 * A hand-set delta is a second density writer and it drifts from the
 * generated table at every token but `$4` — it inverted at `$2`, where
 * `max(8, 7 - 2)` painted a compact Button WIDER than a comfortable one.
 */
// oxlint-disable-next-line react-doctor/only-export-components -- public density helper consumed by other packages through this module path
export const buttonDensityFamily = (family: SizeRecipeFamilyName, densityTight: boolean): SizeRecipeFamilyName =>
  densityTight ? 'controlCompact' : family;

/**
 * Tamagui size-token → px (circular variant still uses the token box).
 * Resolved from the live token scale — not a handwritten mirror of it.
 */
const sizeTokenPx = (size: ButtonSizeInput): number => {
  if (isNumber(size)) {
    return size;
  }
  if (size == null) {
    return MIN_PRESS_TARGET;
  }
  const resolved: unknown = getVariableValue(getSize(size));
  return isNumber(resolved) && Number.isFinite(resolved) ? resolved : MIN_PRESS_TARGET;
};

/** Role within an ActionBar / action region. */
export type ButtonActionRole = 'primary' | 'secondary' | 'chrome';

const sizedFragment = (val: SizeTokens | number) => {
  const recipe = resolveButtonSizeRecipe(val);
  return {
    paddingHorizontal: recipe.paddingHorizontal,
    height: recipe.height,
    minHeight: recipe.height,
  };
};

/** v2 `chromeless`: no fill, border or shadow at rest; hover keeps the frame's hover fill. */
const chromelessStyle = {
  backgroundColor: `transparent hover:${BACKGROUND_HOVER_TOKEN}`,
  borderColor: 'transparent hover:transparent',
  shadowColor: 'transparent',
} as const;

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- resolver input is the raw prop value: any style value, including v3 clause strings and objects
const buttonFrameGeometry = (size: unknown, circular: unknown) => {
  // A conditional (`'2 sm:4'`) size has no single recipe; it paints the default row.
  const token = isString(size) || isNumber(size) ? size : undefined;
  if (circular === true) {
    return circularGeometry(sizeTokenPx(token));
  }
  return token === 0 || token === '' ? undefined : sizedFragment(token ?? 'true');
};

/** The Tamagui theme looked up by token name; entries are resolved Variables carrying `val`. */
const useThemeTokens = (): ThemeTokens => useTheme();

const RADIUS_STOP_BY_TOKEN = new Map<string, SizeRecipeRadiusStop>(Object.entries(SIZE_RECIPE_RADIUS_TOKEN_TO_STOP));

const INTENT_PRIORITY = ['accent', 'error', 'warning', 'success'] as const;

// oxlint-disable-next-line react-doctor/only-export-components -- the styled frame is part of this module's public surface (consumed by @repo/ui and tests)
export const ButtonFrame = styled(View, {
  name: 'Button',
  role: 'button',
  tabIndex: 0,
  cursor: 'pointer',
  justifyContent: 'center',
  alignItems: 'center',
  flexWrap: 'nowrap',
  flexDirection: 'row',
  // Every button carries a 1px
  // border with a TRANSPARENT color so filled and outlined share identical
  // box geometry — only the outlined variant paints `$borderColor`.
  borderColor: 'transparent',
  backgroundColor: `${BACKGROUND_TOKEN} hover:${BACKGROUND_HOVER_TOKEN}`,
  outlineWidth: '0px focus:0px',
  variants: {
    outlined: {
      true: {
        backgroundColor: 'transparent hover:transparent press:transparent',
        borderColor: 'border-color',
      },
    },
    selected: {
      true: {
        backgroundColor: `${BACKGROUND_PRESS_TOKEN} hover:${BACKGROUND_PRESS_TOKEN} press:${BACKGROUND_PRESS_TOKEN}`,
      },
    },
    // Given style by the frame resolver below (it needs `size`).
    circular: styled.dynamic<boolean>(),
    chromeless: { true: chromelessStyle, all: chromelessStyle },
    // `styled(View)` inherits no variants, so without this the
    // `elevation={knobProps.elevation}` the frame passes below (and the
    // per-intent `Button: { elevation }` overrides in defaultIntents) were
    // silently dropped — the elevation knob never reached any Button. Same
    // token→shadow mapping the tamagui stacks use; `chromeless` still zeroes
    // the shadow (its shadowColor: transparent rides the later consumer prop).
    elevation: elevationVariant,
    // Given style by the frame resolver below (it needs `circular`).
    size: styled.dynamic<SizeTokens | number | false>(),
    disabled: {
      true: {
        pointerEvents: 'none',
      },
    },
  } as const,
  defaultVariants: {
    size: true,
  },
}).resolve((props) => buttonFrameGeometry(props.size, props.circular));

/**
 * `variant` is Omitted, and that Omit IS the guard.
 *
 * `ButtonFrame` is `styled(View)` and declares only an `outlined` BOOLEAN, so
 * `variant="outlined"` was never read — it landed on the frame as an unread
 * prop and the button rendered FILLED. Because `TamaguiButtonProps` carries
 * `variant`, the inherited type advertised a channel this component ignores,
 * so 75 call sites across 29 files typechecked, rendered wrong, and said
 * nothing. Declaring the prop and dropping it on the floor is the lying API
 * this component refuses to ship.
 *
 * Omitting it turns every one of those call sites into a compile error instead
 * of a silent no-op, which is what stops the prop coming back. The house
 * channel is the `outlined` boolean.
 *
 * `@repo/ui`' Button still accepts `variant` and maps it
 * onto `outlined` — that shim is the documented raw-tamagui compat hatch, and
 * it declares the prop itself rather than inheriting it from here.
 */
// The frame's own (View) props win where tamagui's Button types a key as a
// text-parent style: v3 types those (fontVariant, textDecorationColor, …)
// differently on a View, and the frame is what receives them.
type ButtonFrameProps = GetProps<typeof ButtonFrame>;
type ButtonRedeclaredKeys = 'size' | 'circular' | 'chromeless' | 'elevation';
type ButtonInheritedProps = Omit<ButtonFrameProps, ButtonRedeclaredKeys> &
  Omit<TamaguiButtonProps, keyof ButtonFrameProps | 'form' | 'icon' | 'iconAfter' | 'variant'>;

export interface ButtonProps extends ButtonInheritedProps {
  /**
   * Size token (`'2'`…, `true` = `'4'`) or a px height. v3's tamagui Button
   * narrowed `size` to xs–xl; the house Button keeps the token scale its
   * size recipes are keyed by.
   */
  size?: SizeTokens | number;
  /** A circle the size token wide (the v2 `themeableVariants.circular`). */
  circular?: boolean;
  /** No fill, border or shadow at rest (the v2 `themeableVariants.chromeless`). */
  chromeless?: boolean | 'all';
  /** Shadow depth as a size token or px (v3 removed the `elevation` style prop). */
  elevation?: SizeTokens | number;
  children?: ReactNode;
  action?: 'submit' | 'reset';
  form?: AnyFormApi;
  loading?: boolean;
  accent?: boolean;
  error?: boolean;
  warning?: boolean;
  success?: boolean;
  skeleton?: boolean;
  outlined?: boolean;
  icon?: IconLike;
  iconAfter?: IconLike;
  compact?: boolean;
  /**
   * Spectrum ActionButton / Polaris `pressed`: selected is FILL, never
   * a second ring. Keyboard focus still paints the outline on the frame.
   */
  selected?: boolean;
  /**
   * Nested surfaces (dialog, overlay, calendar) paint `nestedControl`
   * (below the 44px chrome floor) and restore press with hitSlop. Does not
   * change page-level `circularPressFloor` (toolbar icon wells stay 44px).
   */
  nested?: boolean;
  /**
   * Structured label. Used when `children` is omitted.
   * Prefer `{ verb, noun }` over free-form strings for chrome actions.
   */
  verb?: string;
  noun?: string;
  /**
   * Marks the button for ActionBar one-primary DEV scans.
   * Defaults to `"primary"` when `accent` is set.
   */
  actionRole?: ButtonActionRole;
  /**
   * Hide / explain / upgrade — explains why the control is disabled.
   * With `disabled`, the control switches to `aria-disabled` (stays focusable,
   * presses swallowed) and renders the reason as visible adjacent text wired
   * via `aria-describedby` — works without hover (no
   * hover-only tooltips on disabled). Required in DEV when passing `disabled`
   * — bare `disabled` emits `bare-disabled`.
   */
  disabledReason?: string;
  /**
   * Where the visible reason renders relative to the control. `"below"`
   * (default) stacks it under the button — right for forms and vertical
   * layouts. `"inline"` puts it beside the button on the same line — for
   * toolbar/control rows, where a stacked reason breaks the row's shared
   * control height and wraps into cramped multi-line type.
   */
  disabledReasonPlacement?: 'below' | 'inline';
  /**
   * Opt-in to an explicit numeric `height` / `paddingHorizontal`. Required
   * when those props are numbers; without it DEV-warns `size-recipe-escape`
   * and the size recipe still wins.
   */
  sizeRecipeEscape?: string;
  /**
   * Size-recipe FAMILY: same heights, different ratios.
   * `controlCompact` tightens pad/font/icon/gap at the same height — a theme
   * opt-in, never a per-component tweak. Defaults to `control`.
   */
  recipeFamily?: SizeRecipeFamilyName;
}
/** Knob resolution: recipe, painted radius and the intent-driven knob fragments. */
const useButtonKnobs = ({
  intentFlags,
  compact,
  recipeFamily,
  size,
}: {
  intentFlags: Partial<Record<(typeof INTENT_PRIORITY)[number], boolean>>;
  compact: boolean | undefined;
  recipeFamily: SizeRecipeFamilyName;
  size: SizeTokens | number | undefined;
}) => {
  const intent = INTENT_PRIORITY.find((name) => intentFlags[name] === true);
  // compact is density, not a size step — do not pass it through
  // useResolvedKnobs (size stays on the size axis). The PROP and the
  // density knob share one channel: both pick the recipe FAMILY, the same
  // way resolveKnobs picks it for every other control, so both land the
  // same padX and the internals stay recipe-generated.
  const knobs = useResolvedKnobs({ intent, component: 'Button' });
  const { knobProps } = knobs;
  const resolvedSize = size ?? knobProps.sizeToken;
  const densityTight = compact ?? knobProps.density === 'compact';
  const recipe = resolveButtonSizeRecipe(resolvedSize, buttonDensityFamily(recipeFamily, densityTight));
  const radiusStop: SizeRecipeRadiusStop | undefined = RADIUS_STOP_BY_TOKEN.get(knobProps.borderRadius.borderRadius);
  const paintedRadius = resolveControlRadius(recipe, radiusStop ?? 'medium');
  return { ...knobs, intent, resolvedSize, densityTight, recipe, radiusStop, paintedRadius };
};

interface ButtonModelInput {
  action: ButtonProps['action'];
  loading: ButtonProps['loading'];
  accent: ButtonProps['accent'];
  error: ButtonProps['error'];
  warning: ButtonProps['warning'];
  success: ButtonProps['success'];
  disabled: ButtonProps['disabled'];
  theme: ButtonProps['theme'];
  compact: ButtonProps['compact'];
  disabledReason: ButtonProps['disabledReason'];
  sizeRecipeEscape: ButtonProps['sizeRecipeEscape'];
  height: ButtonProps['height'];
  paddingHorizontal: ButtonProps['paddingHorizontal'];
  tabIndex: ButtonProps['tabIndex'];
  size: ButtonProps['size'];
  id: ButtonProps['id'];
  selected: ButtonProps['selected'];
  form: ButtonProps['form'];
  outlined: ButtonProps['outlined'];
  recipeFamily: SizeRecipeFamilyName;
}

const warnButtonProps = (input: ButtonModelInput) => {
  warnBareDisabled({
    component: 'Button',
    id: input.id,
    disabled: Boolean(input.disabled),
    disabledReason: input.disabledReason,
    // loading / form-invalid are derived — not a bare unexplained disable.
    skip: Boolean(input.loading),
  });
  warnPositiveTabIndex({
    component: 'Button',
    value: isNumber(input.tabIndex) ? input.tabIndex : undefined,
  });
  warnSizeRecipeEscape({
    height: input.height,
    paddingHorizontal: input.paddingHorizontal,
    sizeRecipeEscape: input.sizeRecipeEscape,
    component: 'Button',
    id: input.id,
  });
};

/** Every hook and prop-independent resolution a Button needs, so the render stays hook-order stable. */
const useButtonModel = (input: ButtonModelInput) => {
  const { resolvedForm, isValid } = useButtonForm(input.action, input.form);
  const press = useHoverPress();
  const generatedId = useId();
  warnButtonProps(input);
  const knobs = useButtonKnobs({
    intentFlags: { accent: input.accent, error: input.error, warning: input.warning, success: input.success },
    compact: input.compact,
    recipeFamily: input.recipeFamily,
    size: input.size,
  });
  // Ring color resolved OUTSIDE the intent <Theme> wrapper — the
  // page-scope `$outlineColor` literal (see focusVisibleStyle).
  const parentScopeTheme = useThemeTokens();
  const hostAccentInk = useAccentOnSurface();
  const grouped = useControlGrouped();
  const formInvalid = input.action === 'submit' && resolvedForm != null && !isValid;
  return {
    resolvedForm,
    press,
    generatedId,
    knobs,
    parentScopeTheme,
    hostAccentInk,
    grouped,
    isDisabled: input.disabled === true || input.loading === true || formInvalid,
    themeKey: resolveThemeKey(input.theme, knobs.intent),
    outlined: input.outlined ?? knobs.knobProps.outlined,
    sizeOverrides: resolveSizeOverrides(input.height, input.paddingHorizontal, input.sizeRecipeEscape),
  };
};

type ButtonModel = ReturnType<typeof useButtonModel>;

interface ButtonOwnProps {
  children: ButtonProps['children'];
  icon: ButtonProps['icon'];
  iconAfter: ButtonProps['iconAfter'];
  verb: ButtonProps['verb'];
  noun: ButtonProps['noun'];
  actionRole: ButtonProps['actionRole'];
  accent: ButtonProps['accent'];
  action: ButtonProps['action'];
  loading: ButtonProps['loading'];
  nested: ButtonProps['nested'];
  circular: ButtonProps['circular'];
  chromeless: ButtonProps['chromeless'];
  selected: ButtonProps['selected'];
  onPress: ButtonProps['onPress'];
  onKeyDown: ButtonProps['onKeyDown'];
  tabIndex: ButtonProps['tabIndex'];
  disabledReason: ButtonProps['disabledReason'];
  id: ButtonProps['id'];
  /** `aria-pressed` true/"true" selects the button. */
  pressedSelects: true | undefined;
}

/** Label, icons, floors and the frame context the pure prop builders read. */
const buildButtonFrame = (model: ButtonModel, own: ButtonOwnProps) => {
  const { knobs, press, isDisabled, outlined, themeKey, grouped } = model;
  const { knobProps, recipe } = knobs;
  const nested = own.nested ?? false;
  const { disabledSurface, disabledText } = resolveDisabledPaint({
    isDisabled,
    themeKey,
    disabledState: knobs.disabledState,
    hostScoped: hostScopedWith(model.parentScopeTheme),
  });
  const { isLow, outlinedInkFragment, labelColorFragment } = resolveLabelInk({
    outlined,
    themeKey,
    textAccent: knobProps.textAccent,
    pressing: press.pressing,
    hovering: press.hovering,
    hostAccentInk: model.hostAccentInk,
    hostScoped: hostScopedWith(model.parentScopeTheme),
  });
  const selectedFill = Boolean(own.selected ?? own.pressedSelects) && !isDisabled;
  const iconSize = nested
    ? Math.min(recipe.iconSize, Math.max(12, Math.round(knobProps.nestedControl.px * 0.45)))
    : recipe.iconSize;
  const renderLabelText = createLabelRenderer({
    knobProps,
    nested,
    fontSize: recipe.fontSize,
    labelColorFragment,
    isDisabled,
    disabledText,
  });
  const resolvedChildren: ReactNode =
    own.children ?? (own.verb == null ? null : formatActionLabel({ verb: own.verb, noun: own.noun }));
  // TEXT-RIDES-TEXT: wrap ALL bare string/number children — the
  // array path (coalesced runs), not just the singleton case.
  const textContent = own.loading ? <Spinner size="small" /> : wrapBareTextChildren(resolvedChildren, renderLabelText);
  const { hasIcon, iconElement, iconAfterElement } = renderButtonIcons(own.icon, own.iconAfter, iconSize);
  const explainedDisable = Boolean(own.disabledReason?.trim()) && isDisabled;
  const isCircular = Boolean(own.circular);
  const circularTokenPx = sizeTokenPx(knobs.resolvedSize);
  const visualPx = nested ? knobProps.nestedControl.px : recipe.height;
  const { floorProps, buttonHeightPx } = resolveFloor({
    nested,
    isCircular,
    grouped,
    visualPx,
    circularTokenPx,
  });
  const ctx: FrameContext = {
    knobProps,
    control: knobs.control,
    text: knobs.text,
    disabledState: knobs.disabledState,
    radiusStop: knobs.radiusStop,
    paintedRadius: knobs.paintedRadius,
    fills: resolveFills(selectedFill, outlined),
    size: knobs.resolvedSize,
    padX: recipe.paddingHorizontal,
    visualPx,
    buttonHeightPx,
    gap: hasIcon && (Boolean(resolvedChildren) || Boolean(textContent)) ? knobs.paintedRadius.gap : undefined,
    nested,
    isCircular,
    circularTokenPx,
    grouped,
    outlined,
    isLow,
    isDisabled,
    explainedDisable,
    selectedFill,
    densityTight: knobs.densityTight,
    chromeless: own.chromeless,
    disabledSurface,
    disabledText,
    outlinedInkFragment,
    pageOutlineColor: model.parentScopeTheme.outlineColor?.val,
    tabIndex: own.tabIndex,
    role: own.actionRole ?? (own.accent ? 'primary' : undefined),
    lowHandlers: press.lowAccentHandlers,
    onPress: createPressHandler({
      isDisabled,
      action: own.action,
      form: model.resolvedForm,
      onPress: own.onPress,
    }),
    webKeyDownProps: {
      // SAFETY: the frame is a div on web, so it dispatches DOM key events; tamagui's View props only type the native zero-arg signature.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion, anti-slop/no-chained-type-assertions -- bridging the DOM-event handler to the View prop signature
      onKeyDown: createKeyDownHandler({ isDisabled, onKeyDown: own.onKeyDown }) as unknown as () => void,
    },
  };
  return { ctx, floorProps, textContent, iconElement, iconAfterElement, explainedDisable };
};

export const Button = (buttonProps: ButtonProps) => {
  const {
    children,
    action,
    form: formProp,
    loading,
    accent,
    error,
    warning,
    success,
    skeleton = false,
    outlined: outlinedProp,
    disabled,
    theme,
    onPress,
    onKeyDown,
    tabIndex,
    icon,
    iconAfter,
    compact,
    selected,
    nested = false,
    circular,
    chromeless,
    verb,
    noun,
    actionRole,
    disabledReason,
    disabledReasonPlacement = 'below',
    sizeRecipeEscape,
    recipeFamily = 'control',
    height: heightProp,
    paddingHorizontal: paddingHorizontalProp,
    ...props
  } = buttonProps;
  // Hooks stay above the skeleton early return so the hook order is stable across renders.
  const model = useButtonModel({
    action,
    form: formProp,
    loading,
    accent,
    error,
    warning,
    success,
    outlined: outlinedProp,
    disabled,
    theme,
    compact,
    recipeFamily,
    disabledReason,
    sizeRecipeEscape,
    height: heightProp,
    paddingHorizontal: paddingHorizontalProp,
    tabIndex,
    size: props.size,
    id: props.id,
    selected,
  });
  if (skeleton) {
    const { knobProps, recipe } = model.knobs;
    return (
      <View
        {...knobProps.borderRadius}
        backgroundColor="gray5"
        height={nested ? knobProps.nestedControl.px : recipe.height}
        width={120}
        opacity={0.5}
        {...props}
      />
    );
  }

  const { ctx, floorProps, textContent, iconElement, iconAfterElement, explainedDisable } = buildButtonFrame(model, {
    children,
    icon,
    iconAfter,
    verb,
    noun,
    actionRole,
    accent,
    action,
    loading,
    nested,
    circular,
    chromeless,
    selected,
    onPress,
    onKeyDown,
    tabIndex,
    disabledReason,
    id: props.id,
    pressedSelects: ariaPressedSelects(props),
  });
  const reasonId = explainedDisable ? `${props.id ?? model.generatedId}-disabled-reason` : undefined;

  const buttonElement = (
    <ButtonFrame
      // STD-EJECT-LAST: knob fragments and internal defaults sit BEFORE the
      // consumer spread so `{...props}` stays the one styling eject. The
      // spreads after it are not defaults: the press-target floor must beat
      // the circular geometry, the identity declaration licenses that same
      // shape eject so the radius:none sweep does not flatten circles, and
      // the explained-disable / grouped branches are state & group
      // contracts, not restylable chrome. The layers fold in order: a later
      // plain value replaces only the base, a later clause only its states.
      {...foldStateLayers(
        frameDefaults(ctx),
        props,
        model.sizeOverrides.passthroughSizeProps,
        model.sizeOverrides.sizeRecipeEscapeOverride,
        floorProps,
        frameContracts(ctx, disabledReason, reasonId),
      )}>
      {iconElement}
      {textContent}
      {iconAfterElement}
    </ButtonFrame>
  );

  // v3 dropped component themes: `styled(..., { name: 'Button' })` no longer
  // scopes `<intent>_Button`, so the solid fill / on-fill ink tables went
  // unread and intent Buttons painted the page-level `$background`. The
  // explicit sub-theme restores the `light_error_Button`-style lookup.
  const componentThemed = <Theme name="Button">{buttonElement}</Theme>;
  const themedButton =
    model.themeKey === undefined ? componentThemed : <Theme name={model.themeKey}>{componentThemed}</Theme>;
  if (!explainedDisable) {
    return themedButton;
  }
  return (
    <ButtonDisabledReason
      placement={disabledReasonPlacement}
      reasonId={reasonId}
      reason={disabledReason}>
      {themedButton}
    </ButtonDisabledReason>
  );
};

Button.Icon = TamaguiButton.Icon;
Button.Text = SizableText;
