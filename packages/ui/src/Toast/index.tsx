/**
 * Toast — themed feedback toasts: house anatomy, knob wiring, stacking store
 * and a self-contained viewport (no @tamagui/toast provider — Tamagui v3
 * removed ToastProvider/ToastViewport, so the stack is rendered here).
 *
 * Usage:
 *   1. Mount <ToastViewport /> once (app shell or story). A second mounted
 *      viewport no-ops (DEV warn) and takes over when the first unmounts.
 *   2. Fire from anywhere: useToast().show({ title, description, intent }).
 *
 * Anatomy: elevated overlay surface (knob elevatedSurface — overlay grammar)
 * hue-tinted by the intent sub-theme via <Intent> (one emphasis system, same
 * as Alert/Button): step-1 surface, step-9 accent edge, step-11 icon/action,
 * step-12 title. Semantic hues are tint-independent; accent rides the tint.
 * Expiry policy lives in ./store (per-intent defaults, error ceiling, sticky
 * opt-out); each viewport item owns its auto-dismiss timer (paused while
 * hovered on web) and Escape dismisses a focused toast on web. Enter/exit
 * ride `enter:`/`exit:` clauses + AnimatePresence and honor the animation knob.
 *
 * Layering: toasts are transient feedback, not modal chrome. On web the
 * whole viewport is contained in a stacking context at `zIndex.loading`
 * (1000) so modal overlays (sheet 100000 / dropdown 200000, portaled to the
 * root host) always paint — and hit-test — above it. The stack is
 * `pointerEvents="box-none"`, so ONLY the toast card itself is ever
 * interactive; taps beside a toast reach whatever is underneath.
 */

import { CheckCircleIcon, InfoIcon, WarningCircleIcon, WarningIcon, XIcon } from '@phosphor-icons/react';
import { zIndex } from '@repo/forms';
import {
  Intent,
  MIN_PRESS_TARGET,
  elevationShadow,
  ensureCompositeFocusRing,
  pressTargetHitSlop,
  pressTargetStyle,
  useAccentOnSurface,
  useResolvedKnobs,
  warnBannedErrorWords,
} from '@repo/theme';
import type { KnobProps } from '@repo/theme';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { AccessibilityInfo } from 'react-native';
import { AnimatePresence, SizableText, View, XStack, YStack, isWeb, styled, useTheme } from 'tamagui';
import type { FontSizeTokens, ViewProps } from 'tamagui';

import { useTranslation } from '../shared/i18n';

import {
  claimToastViewport,
  dismissAllToasts,
  dismissToast,
  getToasts,
  getToastViewportOwner,
  releaseToastViewport,
  showToast,
  subscribeToasts,
  subscribeToastViewport,
} from './store';
import type { ToastActionOptions, ToastEntry, ToastIntent, ToastShowOptions } from './store';

export type { ToastActionOptions, ToastEntry, ToastIntent, ToastShowOptions } from './store';
export { dismissAllToasts, dismissToast, showToast } from './store';
export { TOAST_ACTION_MIN_MS, TOAST_DEFAULT_MS, TOAST_ERROR_MS, TOAST_WARNING_MS } from './store';

// ── Intent visuals ────────────────────────────────────────────

const intentIcons: Record<ToastIntent, typeof InfoIcon> = {
  accent: InfoIcon,
  success: CheckCircleIcon,
  warning: WarningIcon,
  error: WarningCircleIcon,
};

// ── useToast ──────────────────────────────────────────────────

export interface UseToastResult {
  /** Show a toast; returns its id */
  show: (options: ToastShowOptions) => string;
  /** Dismiss one toast by id */
  dismiss: (id: string) => void;
  /** Dismiss every visible toast */
  dismissAll: () => void;
  /** Current toast entries (open + exiting) */
  toasts: ToastEntry[];
}

/**
 * Imperative toast hook. Works anywhere — no provider needed beyond a
 * mounted <ToastViewport />.
 */
export const useToast = (): UseToastResult => {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  return useMemo(() => ({ show: showToast, dismiss: dismissToast, dismissAll: dismissAllToasts, toasts }), [toasts]);
};

// ── Press-floor + nested scale ────────────────────────────────
//
// Dismiss X and action are nested overlay chrome: painted boxes stay
// glyph/label-scale (`nestedControl.px`, always < 44) while the press floor
// is the grown-transparent 44px channel. The grown box NEVER paints —
// hover/press ride the inner ring / pill (Chip-dismiss anatomy). The
// keyboard ring attaches to that inner painted box, never the 44px hit box
// (`mp-chip-dismiss` / `mp-chip-dismiss-ring`). One ring contract everywhere:
// the shared house recipe (2px solid $outlineColor, −2 inset)
// rides the inner painted box, not a local $color8 variant.

/** $0.5 token — Chip dismiss ring inset. */
const CLOSE_RING_INSET = 2;
// Beside an action the full horizontal outset would overlap the action's
// press target — cap below half the tightest row gap ($2 ≈ 8px). Same
// pitch-limited anatomy as Alert dismiss-beside-action.
const CLOSE_ADJACENT_OUTSET = 6;

const ALIGN_START = 'flex-start' as const;

const asText = (node: ReactNode): string | undefined =>
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- ReactNode is a wide union; only string children are spoken or screened
  typeof node === 'string' ? node : undefined;

const hasDocument = (): boolean => typeof document !== 'undefined';

const themeColor = (token: { get: () => string } | undefined): string | undefined => token?.get();

// Description steps one token below the label (floored at $1).
const descFontSizeOf = (label: KnobProps['label']): FontSizeTokens => {
  switch (String(label.fontSize)) {
    case '1':
    case '2': {
      return '1';
    }
    case '3': {
      return '2';
    }
    case '4': {
      return '3';
    }
    case '5': {
      return '4';
    }
    default: {
      return label.fontSize;
    }
  }
};

const iconPxForSize = (size: string): number => {
  if (size === 'small') {
    return 16;
  }
  return size === 'large' ? 20 : 18;
};

const closePxForSize = (size: string): number => {
  if (size === 'small') {
    return 12;
  }
  return size === 'large' ? 16 : 14;
};

const toastClosePressProps = (besideAction: boolean, closeVisual: number) => {
  const outset = Math.max(0, Math.ceil((MIN_PRESS_TARGET - closeVisual) / 2));
  return {
    ...pressTargetStyle(),
    ...(besideAction ? { minWidth: closeVisual + CLOSE_ADJACENT_OUTSET * 2 } : null),
    marginVertical: -outset,
    marginHorizontal: -(besideAction ? CLOSE_ADJACENT_OUTSET : outset),
    hitSlop: besideAction ? undefined : pressTargetHitSlop(closeVisual),
  };
};

const toastActionPressProps = (visualH: number) => {
  const outset = Math.max(0, Math.ceil((MIN_PRESS_TARGET - visualH) / 2));
  return {
    ...pressTargetStyle(),
    marginVertical: -outset,
    hitSlop: pressTargetHitSlop(visualH),
  };
};

// Overlay elevation is one step above the control token.
// Tamagui v3 removed the `elevation` style prop, so elevatedSurface's
// `elevation` key is stripped and the overlay token is painted explicitly via
// elevationShadow() so standalone and viewport paint the SAME overlay shadow.
// W1-knob-res exposes `overlayElevation` on knobProps; prefer that when
// present so this local step-up retires itself.
const OVERLAY_ELEVATION_WEB = new Map<string, string>([
  ['1', '2'],
  ['2', '3'],
  ['4', '5'],
]);
const OVERLAY_ELEVATION_NATIVE = new Map<number, number>([
  [20, 28],
  [28, 36],
  [44, 52],
]);

const overlayElevationOf = (knobProps: KnobProps): string | number | undefined => {
  // SAFETY: overlayElevation is optional on older knob resolvers; `in` below checks presence before the read
  const extra = knobProps as KnobProps & { overlayElevation?: string | number };
  if ('overlayElevation' in extra) {
    return extra.overlayElevation;
  }
  const control = knobProps.elevation;
  if (control == null) {
    return undefined;
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- elevation is a web token string or a native number
  if (typeof control === 'string') {
    return OVERLAY_ELEVATION_WEB.get(control) ?? control;
  }
  return OVERLAY_ELEVATION_NATIVE.get(control) ?? control;
};

/** 3px logical intent edge — must live in the style attribute after Tamagui writes. */
const TOAST_INTENT_EDGE_PX = 3;
const TOAST_FRAME_STYLE_ID = 'mp-toast-intent-edge';
const toastIntentEdgeCss =
  '.mp-toast{border-inline-start-width:3px!important;border-inline-start-style:solid!important;}';

const ensureToastIntentEdge = () => {
  if (!hasDocument()) {
    return;
  }
  if (document.querySelector(`#${TOAST_FRAME_STYLE_ID}`)) {
    return;
  }
  const tag = document.createElement('style');
  tag.id = TOAST_FRAME_STYLE_ID;
  tag.textContent = toastIntentEdgeCss;
  document.head.append(tag);
};

const paintToastFrame = (
  node: HTMLElement | null,
  attrs: { size: string; density: string; nestedPx: number; edgeColor?: string },
) => {
  if (!node) {
    return;
  }
  // Native host refs are not HTMLElements. Native already binds testID /
  // data-* via dataAttrs and the intent edge via borderStartWidth.
  if (!('dataset' in node)) {
    return;
  }
  node.dataset.testid = 'toast';
  node.dataset.size = attrs.size;
  node.dataset.density = attrs.density;
  node.dataset.nestedPx = String(attrs.nestedPx);
  node.style.borderInlineStartWidth = `${TOAST_INTENT_EDGE_PX}px`;
  node.style.borderInlineStartStyle = 'solid';
  if (attrs.edgeColor !== undefined && attrs.edgeColor !== '') {
    node.style.borderInlineStartColor = attrs.edgeColor;
  }
};

/**
 * Spoken confirm. Web announces through the frame's live region; native
 * VoiceOver needs an explicit announcement (CopyField's "Copied to
 * clipboard."), so put the title on the frame and announce it the same way
 * field errors do.
 */
const spokenToastText = (title: ReactNode, description?: ReactNode): string | undefined => {
  const chunks: string[] = [];
  const titleText = asText(title)?.trim();
  if (titleText !== undefined && titleText !== '') {
    chunks.push(titleText);
  }
  const descriptionText = asText(description)?.trim();
  if (descriptionText !== undefined && descriptionText !== '') {
    chunks.push(descriptionText);
  }
  return chunks.length ? chunks.join('. ') : undefined;
};

const useAnnounceToast = (text: string | undefined) => {
  useEffect(() => {
    if (isWeb || text === undefined || text === '') {
      return;
    }
    AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
};

// oxlint-disable-next-line react-doctor/only-export-components -- pure a11y prop helper shared with tests, not a component
export const nativeToastA11y = (text: string | undefined, hasControls: boolean, web = isWeb) => {
  if (web) {
    return {};
  }
  // The viewport item frame is tabIndex 0, which Tamagui maps to accessible.
  // Explicit false keeps native controls from disappearing inside that group.
  if (text === undefined || text === '' || hasControls) {
    return { accessible: false as const };
  }
  return {
    accessible: true as const,
    accessibilityLabel: text,
  };
};

/** Native View controls need accessible as well as their button role and label. */
// oxlint-disable-next-line react-doctor/only-export-components -- pure a11y prop helper shared with tests, not a component
export const nativeToastControlA11y = (web = isWeb) => (web ? {} : { accessible: true as const });

// Grown transparent press target. Stays UNPAINTED — the keyboard ring lives on the
// inner pill via `.mp-chip-dismiss:focus-visible .mp-chip-dismiss-ring`.
const ToastActionTarget = styled(View, {
  displayName: 'ToastActionButton',
  render: 'button',
  role: 'button',
  cursor: 'pointer',
  backgroundColor: 'transparent',
  borderWidth: 0,
  alignSelf: 'center',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  // No REST dim. The label is $color11 — the lowest AA-safe step of the hue —
  // sitting straight on the toast fill, so it carries no headroom for a
  // multiplier: 0.9 composited every light intent under 4.5. Hover
  // and press read off the pill's own fill instead.
  outlineWidth: '0px focus:0px focus-visible:0px',
  opacity: 'press:0.95',
});

const ToastActionPill = styled(View, {
  displayName: 'ToastActionPill',
  paddingHorizontal: '2',
  alignItems: 'center',
  justifyContent: 'center',
  backgroundColor: 'hover:color4 press:color5',
});

const ToastCloseTarget = styled(View, {
  displayName: 'ToastCloseButton',
  render: 'button',
  role: 'button',
  cursor: 'pointer',
  backgroundColor: 'transparent',
  borderWidth: 0,
  alignSelf: ALIGN_START,
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  opacity: '0.8 hover:1 press:0.9 focus-visible:1',
  outlineWidth: '0px focus:0px focus-visible:0px',
});

const ToastCloseRing = styled(View, {
  displayName: 'ToastCloseRing',
  padding: '0-5',
  alignItems: 'center',
  justifyContent: 'center',
  // Token-valued radius: the raw `1000` never made it into the emitted CSS
  // (square ring on an intended circle); $12 (50px) is a circle at this
  // button's ≤44px box and survives the style compiler.
  borderRadius: '12',
  backgroundColor: 'hover:color4 press:color5',
});

// ── Intent wrap ───────────────────────────────────────────────

/**
 * Semantic intents ride their hue sub-theme (tint-independent). Accent stays
 * on the BASE theme: its $color9/$color11 already ride the active tint, and
 * the "accent" sub-theme is the SOLID ramp — wrong for an overlay surface.
 */
const IntentWrap = ({ intent, children }: { intent: ToastIntent; children: ReactNode }) => {
  if (intent === 'accent') {
    // oxlint-disable-next-line react/jsx-no-useless-fragment -- `children` is typed ReactNode (may be a Promise), so it can't be returned bare
    return <>{children}</>;
  }
  return <Intent name={intent}>{children}</Intent>;
};

// ── Shared inner anatomy ──────────────────────────────────────

/**
 * Knob + sub-theme derived pieces shared by the standalone Toast and the
 * viewport items. Must be called INSIDE the <Intent> wrapper so the theme
 * tokens resolve on the intent hue.
 */
const consumerStyleOf = (style: ToastInnerProps['style']): CSSProperties | undefined => {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- style is a union of object, array and number ids; only plain objects are spread
  if (style == null || typeof style !== 'object' || Array.isArray(style)) {
    return undefined;
  }
  // SAFETY: web style is a plain CSS object here (non-array object checked above)
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Tamagui style prop type is wider than CSSProperties
  return style as CSSProperties;
};

// oxlint-disable-next-line sonarjs/bool-param-default -- undefined (inherit density knob) differs from false (force comfortable)
const useToastVisuals = (intent: ToastIntent, compact: boolean | undefined) => {
  const { knobProps } = useResolvedKnobs({ intent, component: 'Toast', compact });
  if (hasDocument()) {
    ensureCompositeFocusRing();
    ensureToastIntentEdge();
  }
  const theme = useTheme();
  const accentOnSurface = useAccentOnSurface();
  const isAccent = intent === 'accent';
  // Semantic hues: step 11 — lowest AA-safe step of the hue on the step-1/2
  // surface (resolves to a CSS var on web, concrete value on native).
  // Accent glyphs ride $accentColor, which the build holds to 4.5:1 on the
  // page surfaces in both schemes. The action label takes
  // useAccentOnSurface: the most chromatic accent step that still clears AA
  // 4.5:1 on color1/color2.
  const iconColor = themeColor(isAccent ? theme.accentColor : theme.color11);
  const accentTextColor = isAccent ? accentOnSurface : 'color11';
  const { size } = knobProps;
  const iconPx = iconPxForSize(size);
  const closePx = closePxForSize(size);
  const nestedPx = knobProps.nestedControl.px;
  const descFontSize = descFontSizeOf(knobProps.label);
  const closeVisual = closePx + CLOSE_RING_INSET * 2;
  const closeRadius = knobProps.pointy ? 0 : '12';
  // Its `elevation` key is replaced by the overlay step's shadow in frameProps below.
  // oxlint-disable-next-line sonarjs/no-unused-vars -- elevation is pulled out only to keep it from the rest spread
  const { elevation: _controlElevation, ...elevatedChrome } = knobProps.elevatedSurface;
  const overlayElevation = overlayElevationOf(knobProps);
  const edgeColor = themeColor(isAccent ? theme.accentBackground : theme.color9);
  // Intent accent edge (solid hue) — decorative, so no AA floor. Logical
  // start so the stripe mirrors in RTL. Tamagui writes resolved styles into
  // the same style attribute and clobbers a style set on elevatedSurface
  // (SB-M-1215); we apply this LAST on the host and re-paint after commit.
  const intentEdgeStyle: CSSProperties | undefined = isWeb
    ? {
        borderInlineStartWidth: TOAST_INTENT_EDGE_PX,
        borderInlineStartStyle: 'solid',
        borderInlineStartColor: edgeColor,
      }
    : undefined;
  const nativeEdgeProps = isWeb
    ? undefined
    : {
        borderStartWidth: TOAST_INTENT_EDGE_PX,
        borderStartColor: isAccent ? 'accentBackground' : 'color9',
      };
  return {
    knobProps,
    iconColor,
    accentTextColor,
    iconPx,
    closePx,
    nestedPx,
    closeVisual,
    closeRadius,
    descFontSize,
    overlayElevation,
    edgeColor,
    intentEdgeStyle,
    dataAttrs: {
      testID: 'toast',
      'data-testid': 'toast',
      'data-size': knobProps.size,
      'data-density': knobProps.density,
      'data-nested-px': String(nestedPx),
    },
    frameProps: {
      ...elevatedChrome,
      ...knobProps.panelPadding,
      ...knobProps.gap,
      ...elevationShadow(overlayElevation),
      ...nativeEdgeProps,
      width: 360,
      maxWidth: '100%',
      flexDirection: 'row' as const,
      alignItems: 'flex-start' as const,
    },
  };
};

interface ToastBodyProps {
  title: ReactNode;
  description?: ReactNode;
  intent: ToastIntent;
  iconColor?: string;
  iconPx: number;
  descFontSize: FontSizeTokens;
  labelFontProps: KnobProps['label'];
  bodyFontProps: { fontFamily: string; fontWeight: string };
}

const ToastBody = ({
  title,
  description,
  intent,
  iconColor,
  iconPx,
  descFontSize,
  labelFontProps,
  bodyFontProps,
}: ToastBodyProps) => {
  const Icon = intentIcons[intent];
  const titleText = asText(title);
  if (titleText !== undefined) {
    warnBannedErrorWords(titleText, { component: 'Toast' });
  }
  const descriptionText = asText(description);
  if (descriptionText !== undefined) {
    warnBannedErrorWords(descriptionText, { component: 'Toast' });
  }
  return (
    <>
      <View
        flexShrink={0}
        height={iconPx + 1}
        justifyContent="center"
        paddingTop={1}
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no">
        <Icon
          size={iconPx}
          weight="fill"
          color={iconColor}
        />
      </View>
      <YStack
        flexGrow={1}
        flexShrink={1}
        gap="1"
        minWidth={0}
        justifyContent="center">
        <SizableText
          {...labelFontProps}
          fontWeight="600"
          color="color12">
          {title}
        </SizableText>
        {description != null && description !== '' && (
          <SizableText
            {...bodyFontProps}
            fontSize={descFontSize}
            color="color11">
            {description}
          </SizableText>
        )}
      </YStack>
    </>
  );
};

interface ToastActionLabelProps {
  label: string;
  color: string;
  labelFontProps: KnobProps['label'];
}

const ToastActionLabel = ({ label, color, labelFontProps }: ToastActionLabelProps) => {
  // Action label is weight 400. Never 500, never 600.
  // Measure the TEXT NODE — a wrapping frame's weight is not the label's.
  const inkStyle = isWeb && !color.startsWith('$') ? { color } : undefined;
  return (
    <SizableText
      {...labelFontProps}
      fontWeight="400"
      // SAFETY: color is a Tamagui color token or a resolved color string
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- token unions can't be derived from a runtime knob
      color={color as never}
      style={inkStyle}>
      {label}
    </SizableText>
  );
};

// ── Toast (standalone / controlled) ──────────────────────────

export interface ToastProps extends Omit<ViewProps, 'children'> {
  /** Short headline */
  title: ReactNode;
  /** Supporting copy */
  description?: ReactNode;
  /** Semantic intent — accent (default) / success / warning / error */
  intent?: ToastIntent;
  /** Optional action button (e.g. Undo) */
  action?: ToastActionOptions;
  /** Called when the close button is pressed */
  onDismiss?: () => void;
  /** Show the close button (default: true when onDismiss is provided) */
  dismissible?: boolean;
  /**
   * Compact density override. `true` forces compact (space/padding only);
   * `false` forces comfortable. Omit to follow the density knob. Size and
   * density stay independent axes.
   */
  compact?: boolean;
}

interface ToastInnerProps extends ToastProps {
  intent: ToastIntent;
}

type ToastVisuals = ReturnType<typeof useToastVisuals>;

/** Frame ref plus the layout effect that paints size / density / edge chrome onto it. */
const usePaintedToastFrame = ({ knobProps, nestedPx, edgeColor }: ToastVisuals) => {
  const frameRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    paintToastFrame(frameRef.current, {
      size: knobProps.size,
      density: knobProps.density,
      nestedPx,
      edgeColor,
    });
  });
  return frameRef;
};

const ToastActionContent = ({ label, visuals }: { label: string; visuals: ToastVisuals }) => (
  <ToastActionPill
    className="mp-chip-dismiss-ring"
    {...visuals.knobProps.borderRadiusNested}
    height={visuals.nestedPx}
    minHeight={visuals.nestedPx}>
    <ToastActionLabel
      label={label}
      color={visuals.accentTextColor}
      labelFontProps={visuals.knobProps.label}
    />
  </ToastActionPill>
);

const ToastCloseContent = ({ visuals }: { visuals: ToastVisuals }) => (
  <ToastCloseRing
    className="mp-chip-dismiss-ring"
    borderRadius={visuals.closeRadius}>
    <XIcon
      size={visuals.closePx}
      color={visuals.iconColor}
    />
  </ToastCloseRing>
);

const ToastBodyFor = ({
  title,
  description,
  intent,
  visuals,
}: {
  title: ReactNode;
  description: ReactNode;
  intent: ToastIntent;
  visuals: ToastVisuals;
}) => (
  <ToastBody
    title={title}
    description={description}
    intent={intent}
    iconColor={visuals.iconColor}
    iconPx={visuals.iconPx}
    descFontSize={visuals.descFontSize}
    labelFontProps={visuals.knobProps.label}
    bodyFontProps={visuals.knobProps.body}
  />
);

const webToastAria = (spoken: string | undefined) =>
  isWeb
    ? {
        role: 'status' as const,
        'aria-live': 'polite' as const,
        'aria-atomic': true,
        'aria-label': spoken,
      }
    : {};

const ToastInner = (allProps: ToastInnerProps) => {
  const { title, description, intent, action, onDismiss, dismissible, compact, ...props } = allProps;
  const { t } = useTranslation();
  const visuals = useToastVisuals(intent, compact);
  const { knobProps, nestedPx, closeVisual, frameProps, dataAttrs, intentEdgeStyle } = visuals;
  const showClose = dismissible ?? onDismiss != null;
  const hasDescription = Boolean(description);
  const spoken = spokenToastText(title, description);
  useAnnounceToast(spoken);
  const frameRef = usePaintedToastFrame(visuals);
  const consumerStyle = consumerStyleOf(props.style);
  return (
    <XStack
      {...webToastAria(spoken)}
      {...nativeToastA11y(spoken, action != null || showClose)}
      className="mp-toast"
      transition={knobProps.transition}
      {...frameProps}
      alignItems={hasDescription ? ALIGN_START : 'center'}
      {...props}
      {...dataAttrs}
      // SAFETY: web host ref is an HTMLElement; Tamagui's ref type is the cross-platform TamaguiElement
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- RefObject<HTMLElement> isn't assignable to Ref<TamaguiElement>
      ref={frameRef as never}
      style={{ ...consumerStyle, ...intentEdgeStyle }}>
      <ToastBodyFor
        title={title}
        description={description}
        intent={intent}
        visuals={visuals}
      />
      {action && (
        <ToastActionTarget
          {...nativeToastControlA11y()}
          className="mp-chip-dismiss"
          {...toastActionPressProps(nestedPx)}
          aria-label={action.altText ?? action.label}
          onPress={() => {
            action.onPress();
          }}>
          <ToastActionContent
            label={action.label}
            visuals={visuals}
          />
        </ToastActionTarget>
      )}
      {showClose && (
        <ToastCloseTarget
          {...nativeToastControlA11y()}
          className="mp-chip-dismiss"
          aria-label={t('Dismiss notification')}
          alignSelf={hasDescription ? ALIGN_START : 'center'}
          {...toastClosePressProps(action != null, closeVisual)}
          onPress={() => onDismiss?.()}>
          <ToastCloseContent visuals={visuals} />
        </ToastCloseTarget>
      )}
    </XStack>
  );
};

/**
 * Presentational toast surface. Controlled: the parent owns visibility and
 * receives `onDismiss`. For the imperative/uncontrolled flow use
 * `useToast().show(...)` with a mounted <ToastViewport />.
 */
export const Toast = ({ intent = 'accent', ...props }: ToastProps) => (
  <IntentWrap intent={intent}>
    <ToastInner
      intent={intent}
      {...props}
    />
  </IntentWrap>
);

// ── Viewport item (imperative flow) ──────────────────────────

interface ToastItemProps {
  entry: ToastEntry;
  isTop: boolean;
  compact?: boolean;
}

// Enter/exit clauses (fade + slide in from the stack edge + slight scale).
const ENTER_EXIT_TOP = {
  opacity: 'enter:0 exit:0',
  y: 'enter:-16px exit:-16px',
  scale: 'enter:0.97 exit:0.97',
} as const;
const ENTER_EXIT_BOTTOM = {
  opacity: 'enter:0 exit:0',
  y: 'enter:16px exit:16px',
  scale: 'enter:0.97 exit:0.97',
} as const;

/** Viewport-item policy: enter/exit clauses and announcement urgency. */
const toastItemPolicy = (entry: ToastEntry, isTop: boolean) => ({
  enterExit: isTop ? ENTER_EXIT_TOP : ENTER_EXIT_BOTTOM,
  assertive: entry.intent === 'error' || entry.intent === 'warning',
});

/**
 * Auto-dismiss for one viewport item (`duration` 0 = sticky, never expires).
 * Hover pauses the countdown and resumes with the time that was left, so
 * reading a toast never restarts it; re-showing the same id resets it.
 */
const useToastAutoDismiss = (entry: ToastEntry, paused: boolean) => {
  const remainingRef = useRef(entry.duration);
  // Declared before the timer effect: on a re-show its reset runs after the
  // timer cleanup has subtracted the elapsed time.
  useEffect(() => {
    remainingRef.current = entry.duration;
  }, [entry]);
  useEffect(() => {
    if (!entry.open || entry.duration === 0 || paused) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the effect returns a cleanup on other paths; a bare return trips consistent-return
      return undefined;
    }
    const startedAt = Date.now();
    const timer = setTimeout(() => {
      dismissToast(entry.id);
    }, remainingRef.current);
    return () => {
      clearTimeout(timer);
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAt));
    };
  }, [entry, paused]);
};

const webToastItemAria = (spoken: string | undefined, assertive: boolean) =>
  isWeb
    ? {
        role: assertive ? ('alert' as const) : ('status' as const),
        'aria-live': assertive ? ('assertive' as const) : ('polite' as const),
        'aria-atomic': true,
        'aria-label': spoken,
      }
    : {};

const ToastItemAction = ({
  entryId,
  action,
  visuals,
}: {
  entryId: string;
  action: NonNullable<ToastEntry['action']>;
  visuals: ToastVisuals;
}) => (
  <ToastActionTarget
    {...nativeToastControlA11y()}
    className="mp-chip-dismiss"
    {...toastActionPressProps(visuals.nestedPx)}
    aria-label={action.altText ?? action.label}
    onPress={() => {
      action.onPress();
      dismissToast(entryId);
    }}>
    <ToastActionContent
      label={action.label}
      visuals={visuals}
    />
  </ToastActionTarget>
);

const ToastItemClose = ({
  entryId,
  hasAction,
  alignSelf,
  visuals,
}: {
  entryId: string;
  hasAction: boolean;
  alignSelf: typeof ALIGN_START | 'center';
  visuals: ToastVisuals;
}) => {
  const { t } = useTranslation();
  return (
    <ToastCloseTarget
      {...nativeToastControlA11y()}
      className="mp-chip-dismiss"
      aria-label={t('Dismiss notification')}
      {...toastClosePressProps(hasAction, visuals.closeVisual)}
      alignSelf={alignSelf}
      onPress={() => {
        dismissToast(entryId);
      }}>
      <ToastCloseContent visuals={visuals} />
    </ToastCloseTarget>
  );
};

const ToastItemInner = ({ entry, isTop, compact }: ToastItemProps) => {
  const visuals = useToastVisuals(entry.intent, compact);
  const { knobProps, frameProps, dataAttrs, intentEdgeStyle } = visuals;
  const { enterExit, assertive } = toastItemPolicy(entry, isTop);
  const [hovered, setHovered] = useState(false);
  useToastAutoDismiss(entry, hovered);
  const hasDescription = Boolean(entry.description);
  const crossAlign = hasDescription ? ALIGN_START : 'center';
  const spoken = spokenToastText(entry.title, entry.description);
  useAnnounceToast(entry.open ? spoken : undefined);
  const frameRef = usePaintedToastFrame(visuals);
  return (
    <XStack
      {...webToastItemAria(spoken, assertive)}
      // Keyboard-reachable so Escape can dismiss it (web).
      tabIndex={0}
      {...nativeToastA11y(spoken, entry.action != null || entry.dismissible)}
      className="mp-toast"
      pointerEvents="auto"
      transition={knobProps.transition}
      {...enterExit}
      {...frameProps}
      alignItems={crossAlign}
      {...dataAttrs}
      onMouseEnter={() => {
        setHovered(true);
      }}
      onMouseLeave={() => {
        setHovered(false);
      }}
      onKeyDown={(event: { key: string }) => {
        if (event.key === 'Escape') {
          dismissToast(entry.id);
        }
      }}
      // SAFETY: web host ref is an HTMLElement; Tamagui's ref type is the cross-platform TamaguiElement
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- RefObject<HTMLElement> isn't assignable to Ref<TamaguiElement>
      ref={frameRef as never}
      style={intentEdgeStyle}>
      <ToastBodyFor
        title={entry.title}
        description={entry.description}
        intent={entry.intent}
        visuals={visuals}
      />
      {entry.action && (
        <ToastItemAction
          entryId={entry.id}
          action={entry.action}
          visuals={visuals}
        />
      )}
      {entry.dismissible && (
        <ToastItemClose
          entryId={entry.id}
          hasAction={entry.action != null}
          alignSelf={crossAlign}
          visuals={visuals}
        />
      )}
    </XStack>
  );
};

const ToastItem = (props: ToastItemProps) => (
  <IntentWrap intent={props.entry.intent}>
    <ToastItemInner {...props} />
  </IntentWrap>
);

// ── ToastViewport ────────────────────────────────────────────

export type ToastPlacement = 'top' | 'top-left' | 'top-right' | 'bottom' | 'bottom-left' | 'bottom-right';

export interface ToastViewportProps {
  /** Where toasts stack. Default: bottom-right on web, top on native. */
  placement?: ToastPlacement;
  /**
   * @deprecated No effect: every toast resolves its own duration from the
   * store's per-intent policy at show time.
   */
  duration?: number;
  /** Screen-reader label for the toast region (web) */
  label?: string;
  /**
   * @deprecated No effect: the F8 focus hotkey came from the @tamagui/toast
   * viewport that Tamagui v3 removed.
   */
  hotkey?: string[];
  /**
   * Compact density override for every stacked toast. Omit to follow the
   * density knob — size and density stay independent.
   */
  compact?: boolean;
}

const placementStyles: Record<
  ToastPlacement,
  { top?: number; bottom?: number; left?: number; right?: number; alignItems?: 'center' }
> = {
  top: { top: 16, left: 0, right: 0, alignItems: 'center' },
  'top-left': { top: 16, left: 16 },
  'top-right': { top: 16, right: 16 },
  bottom: { bottom: 16, left: 0, right: 0, alignItems: 'center' },
  'bottom-left': { bottom: 16, left: 16 },
  'bottom-right': { bottom: 16, right: 16 },
};

/**
 * Toast host: renders the store's open toasts in a positioned stack. Mount
 * once (app shell / story); a second mounted viewport renders nothing (DEV
 * warn) and takes over when the first unmounts, so screen-level hosts stay
 * safe under a shell-level one.
 */
export const ToastViewport = ({
  placement = isWeb ? 'bottom-right' : 'top',
  label: labelProp,
  compact,
}: ToastViewportProps) => {
  const { t } = useTranslation();
  const label = labelProp ?? t('Notification');
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  const { knobProps } = useResolvedKnobs();
  const isTop = placement.startsWith('top');

  // Single-viewport contract: the module-level store would render every
  // toast once per mounted viewport, so the first mounted host wins and the
  // rest no-op until it unmounts.
  const viewportId = useId();
  useEffect(() => {
    claimToastViewport(viewportId);
    return () => {
      releaseToastViewport(viewportId);
    };
  }, [viewportId]);
  const owner = useSyncExternalStore(subscribeToastViewport, getToastViewportOwner, getToastViewportOwner);
  if (owner !== viewportId) {
    return null;
  }

  // Closed entries linger in the store for TOAST_EXIT_MS; AnimatePresence
  // keeps them mounted while exitStyle plays, so only open ones render here.
  const stack = (
    <YStack
      {...(isWeb ? { role: 'region' as const, 'aria-label': label } : {})}
      position={isWeb ? 'fixed' : 'absolute'}
      zIndex={zIndex.loading}
      pointerEvents="box-none"
      flexDirection={isTop ? 'column-reverse' : 'column'}
      {...knobProps.gap}
      {...placementStyles[placement]}>
      <AnimatePresence>
        {toasts.flatMap((entry) =>
          entry.open
            ? [
                <ToastItem
                  key={entry.id}
                  entry={entry}
                  isTop={isTop}
                  compact={compact}
                />,
              ]
            : [],
        )}
      </AnimatePresence>
    </YStack>
  );

  if (!isWeb) {
    return stack;
  }

  // Web layering: a zero-size stacking context at the house toast tier
  // (zIndex.loading = 1000) contains the fixed stack, so modal surfaces
  // portaled to the root host (sheet 1e5 / dropdown 2e5) paint and hit-test
  // above every toast. position:fixed geometry inside is unaffected — only
  // paint order is contained.
  return (
    <View
      position="absolute"
      zIndex={zIndex.loading}
      data-testid="toast-layer">
      {stack}
    </View>
  );
};
