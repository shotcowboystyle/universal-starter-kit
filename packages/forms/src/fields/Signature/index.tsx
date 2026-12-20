import { EraserIcon } from '@phosphor-icons/react';
import {
  elevationShadow,
  useTouchSurface,
  ensureFocusVisibleRing,
  ensureKeyboardModalityTracking,
  wasKeyboardFocus,
  transitionProps,
} from '@repo/theme';
import type { DisabledSurfaceProps, KnobProps } from '@repo/theme';
import type { ReactNode } from 'react';
import { useCallback, useState } from 'react';
// Named import (not default): under tamagui 2.7.6 the vitest/vite pipeline
// resolves this module's CJS build with node-style interop, so a default
// import binds the module object instead of the Svg component. The named
// export is identical in both react-native-svg and tamagui's web shim.
import { Path, Svg } from 'react-native-svg';
import type { SvgProps } from 'react-native-svg';
import type { SizeTokens } from 'tamagui';
import { isWeb, Text, XStack, YStack, styled, useTheme as useTamaguiTheme } from 'tamagui';

import { BoundFieldLayout } from '../../BoundFieldLayout';
import type { StringFieldProps } from '../../BoundFieldLayout';
import { Button } from '../../Button';
import { FieldLayout, useFieldDescribedBy } from '../../FieldLayout';
import { formCommonColors, formInputColors } from '../../shared/color-ramps';
import { flattenStateStyles } from '../../shared/flat-states';
import { t } from '../../shared/t';
import { clampRadiusForLargeComponent, getFieldHeight, useFormField, useResolvedValidators } from '../../shared/utils';
import { Skeleton } from '../../Skeleton';

import { parseSignatureValue, renderPadPaths } from './signature-strokes';
import { useSignatureStrokes } from './use-signature-strokes';
import type { DrawEvent, PadSize } from './use-signature-strokes';

/**
 * Convert a signature value (from Signature's value/onChange) to an SVG string.
 * @param value - The stored signature value (base64 JSON)
 * @param width - Output SVG width (default 500)
 * @param height - Output SVG height (default 200)
 * @param penColor - Stroke color (default currentColor so the host scheme tints ink)
 * @returns SVG string or empty string if no strokes
 */
// oxlint-disable-next-line react-doctor/only-export-components -- public helper co-located with Signature; consumers import both from this module
export const signatureValueToSvg = (value: string, width = 500, height = 200, penColor = 'currentColor'): string => {
  const strokes = parseSignatureValue(value);
  if (strokes.length === 0) {
    return '';
  }

  const pathElements = renderPadPaths(strokes, null, width, height)
    .filter(Boolean)
    .map((d) => `<path d="${d}" fill="${penColor}" stroke="${penColor}" stroke-width="1"/>`)
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${pathElements}</svg>`;
};

// Rows of field height for the signature pad (3x single-line input height)
const signatureHeightRows = 3;
/** Legal-pad aspect (width / height). Size token supplies the height; this keeps the ratio. */
const signatureAspect = 2.5;
const defaultClearIcon = <EraserIcon size={16} />;

// Large-canvas family: honor elevation on the
// pad FRAME the same way FileUpload's dropzone does — a styled surface that
// accepts the resolver token. Ink stays clipped; web box-shadow paints
// outside overflow:hidden.
const SignaturePadFrame = styled(YStack, {
  name: 'SignaturePad',
  position: 'relative',
  overflow: 'hidden',
  userSelect: 'none',
  outlineWidth: 0,
});

interface SignatureCanvasProps {
  id?: string;
  hasLabel?: boolean;
  value: string;
  onValueChange: (v: string) => void;
  disabled: boolean;
  readOnly?: boolean;
  width: number;
  height: number;
  penColor: string;
  backgroundColor?: string;
  knobProps: KnobProps;
  disabledSurface?: DisabledSurfaceProps;
  size?: SizeTokens;
  error?: string | boolean;
  clearIcon: ReactNode;
  required?: boolean;
  hasError?: boolean;
}

const hasErrorValue = (error: string | boolean | undefined): boolean =>
  error !== undefined && error !== false && error !== '';

const getPadCursor = (disabled: boolean, readOnly: boolean): 'not-allowed' | 'default' | 'crosshair' => {
  if (disabled) {
    return 'not-allowed';
  }
  return readOnly ? 'default' : 'crosshair';
};

const padTabIndex = (canFocus: boolean): 0 | -1 => (canFocus ? 0 : -1);

interface PadKeyEvent {
  target: unknown;
  currentTarget: unknown;
  key?: string;
  preventDefault?: () => void;
}

const CLEAR_KEYS = new Set(['Backspace', 'Delete', 'Escape']);

/** The measured pad size; strokes are stored normalized against it. */
const usePadSize = () => {
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const handleLayout = useCallback((event: { nativeEvent: { layout: { width: number; height: number } } }) => {
    const { width, height } = event.nativeEvent.layout;
    setDimensions({ width, height });
  }, []);
  return { dimensions, handleLayout };
};

/** The house ring paints only on keyboard-origin focus. */
const usePadFocusRing = () => {
  const [kbFocus, setKbFocus] = useState(false);
  const handleFocus = useCallback(() => {
    if (isWeb && wasKeyboardFocus()) {
      setKbFocus(true);
    }
  }, []);
  const handleBlur = useCallback(() => {
    setKbFocus(false);
  }, []);
  return { kbFocus, handleFocus, handleBlur };
};

interface PadSvgHandlers {
  handleStart: (event: DrawEvent) => void;
  handleMove: (event: DrawEvent) => void;
  handleEnd: () => void;
}

/** Pointer handlers on web, responder handlers on native. */
const padSvgProps = (handlers: PadSvgHandlers, canDraw: boolean, cursor: string) => {
  const { handleStart, handleMove, handleEnd } = handlers;
  if (isWeb) {
    return {
      onPointerDown: handleStart,
      onPointerMove: handleMove,
      onPointerUp: handleEnd,
      onLostPointerCapture: handleEnd,
      style: {
        touchAction: 'none' as const,
        userSelect: 'none' as const,
        outline: 'none',
        cursor,
        backgroundColor: 'transparent',
      },
    };
  }
  return {
    onStartShouldSetResponder: () => canDraw,
    onMoveShouldSetResponder: () => canDraw,
    onResponderGrant: handleStart,
    onResponderMove: handleMove,
    onResponderRelease: handleEnd,
    onResponderTerminate: handleEnd,
    style: { backgroundColor: 'transparent' },
  };
};

/** Legal-pad baseline (DocuSign / Adobe Sign): X + rule behind ink. */
const PadBaseline = ({ knobProps }: { knobProps: KnobProps }) => (
  <XStack
    position="absolute"
    bottom="22%"
    left={knobProps.control.paddingHorizontal}
    right={knobProps.control.paddingHorizontal}
    alignItems="center"
    pointerEvents="none"
    opacity={0.55}
    {...knobProps.gap}>
    <Text
      color={formCommonColors.muted}
      fontStyle="italic"
      {...knobProps.body}
      {...knobProps.controlType}>
      {t('X')}
    </Text>
    <YStack
      flex={1}
      height={1}
      backgroundColor={formCommonColors.divider}
    />
  </XStack>
);

/** Hide arm: clearing is irrelevant until something is drawn; the overlay is absolutely positioned, so appearing at first stroke shifts no layout. */
const PadClearButton = (props: { knobProps: KnobProps; clearIcon: ReactNode; onClear: () => void }) => (
  <XStack
    position="absolute"
    bottom="2"
    insetInlineEnd="2"
    pointerEvents="box-none"
    alignItems="flex-end"
    justifyContent="flex-end">
    <Button
      size="2"
      onPress={props.onClear}
      icon={props.clearIcon}>
      <Button.Text {...props.knobProps.body}>{t('Clear')}</Button.Text>
    </Button>
  </XStack>
);

interface PadInkProps {
  paths: string[];
  penColor: string;
  dimensions: PadSize;
  svgProps: ReturnType<typeof padSvgProps>;
}

const PadInk = ({ paths, penColor, dimensions, svgProps }: PadInkProps) => (
  <Svg
    width="100%"
    height="100%"
    viewBox={`0 0 ${dimensions.width || 100} ${dimensions.height || 100}`}
    // SAFETY: react-native-svg forwards unknown props to the DOM <svg> on web (pointer handlers) and the responder props on native; its SvgProps type omits the web-only pointer events.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the SAFETY note above
    {...(svgProps as SvgProps)}>
    {paths.map((d, i) => (
      <Path
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- strokes are positional and carry no stable id; identical strokes would collide on a path-string key
        key={i}
        d={d}
        fill={penColor}
        stroke={penColor}
        strokeWidth={1}
      />
    ))}
  </Svg>
);

interface PadAriaInput {
  required: boolean | undefined;
  hasError: boolean | undefined;
  readOnly: boolean | undefined;
  disabled: boolean;
  canDraw: boolean;
  hasLabel: boolean | undefined;
  hasInk: boolean;
  kbFocus: boolean;
  describedBy: string | undefined;
  minHeightPx: number;
}

const padStateProps = (input: PadAriaInput) => ({
  'aria-required': input.required ?? undefined,
  'aria-invalid': input.hasError ?? undefined,
  'aria-readonly': input.readOnly ?? undefined,
  'aria-disabled': input.disabled || undefined,
  'aria-describedby': input.describedBy,
  'aria-keyshortcuts': input.canDraw ? 'Delete Backspace Escape' : undefined,
  'data-signature': 'pad',
  'data-min-height': input.minHeightPx,
  'data-signed': input.hasInk ? 'true' : 'false',
  'data-keyboard-ring': input.kbFocus ? 'true' : undefined,
  ...(input.hasLabel ? null : { 'aria-label': input.hasInk ? t('Signature, signed') : t('Signature, empty') }),
});

const errorBorderColors = {
  base: formCommonColors.error,
  hover: formCommonColors.error,
  focus: formCommonColors.error,
};

/** Frame chrome: surface, border, hover/focus and the keyboard ring. */
const padChromeProps = (props: SignatureCanvasProps, minHeightPx: number, kbFocus: boolean) => {
  const { knobProps, disabled, disabledSurface, backgroundColor, error } = props;
  const borderColors = hasErrorValue(error) ? errorBorderColors : formInputColors.border;
  return flattenStateStyles({
    ...knobProps.inputSurface,
    backgroundColor: backgroundColor ?? knobProps.inputBackground,
    ...(disabled ? disabledSurface : undefined),
    borderRadius: clampRadiusForLargeComponent(knobProps.borderRadius.borderRadius),
    borderWidth: knobProps.borderRadius.borderWidth,
    ...elevationShadow(knobProps.elevation),
    borderColor: borderColors.base,
    aspectRatio: props.width / props.height,
    minHeight: minHeightPx,
    hoverStyle: disabled ? undefined : { borderColor: borderColors.hover },
    focusStyle: { outlineWidth: 0, borderColor: borderColors.focus },
    focusVisibleStyle: ensureFocusVisibleRing({ outlineOffset: -2, borderColor: borderColors.focus }),
    ...(kbFocus ? ensureFocusVisibleRing({ outlineOffset: -2 }) : undefined),
    ...transitionProps(knobProps.transition),
  });
};

const SignatureCanvasImpl = (props: SignatureCanvasProps) => {
  const { id, value, onValueChange, disabled, readOnly, width, height, penColor, knobProps, clearIcon } = props;
  const hydrationTouch = useTouchSurface();
  const describedBy = useFieldDescribedBy();
  const { dimensions, handleLayout } = usePadSize();
  const { kbFocus, handleFocus, handleBlur } = usePadFocusRing();
  const canDraw = !disabled && !readOnly;
  const canFocus = !disabled;
  const { strokes, currentStroke, handleStart, handleMove, handleEnd, handleClear, hasInkToClear } =
    useSignatureStrokes({ value, onValueChange, canDraw, dimensions });
  // SAFETY: knobProps.sizeToken is always a size-token key ($1..$N)
  const resolvedSizeToken = (props.size ?? knobProps.sizeToken) as SizeTokens;
  const minHeightPx = getFieldHeight(resolvedSizeToken, signatureHeightRows, hydrationTouch);
  const hasInk = strokes.length > 0 || currentStroke !== null;
  const cursor = getPadCursor(disabled, readOnly === true);

  if (isWeb) {
    ensureKeyboardModalityTracking();
  }

  const handlePadKeyDown = (e: PadKeyEvent) => {
    if (e.target !== e.currentTarget || !canDraw || !CLEAR_KEYS.has(e.key ?? '') || !hasInkToClear()) {
      return;
    }
    e.preventDefault?.();
    handleClear();
  };

  return (
    <SignaturePadFrame
      id={id}
      onLayout={handleLayout}
      {...padChromeProps(props, minHeightPx, kbFocus)}
      cursor={cursor}
      tabIndex={padTabIndex(canFocus)}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onKeyDown={isWeb ? handlePadKeyDown : undefined}
      {...padStateProps({
        required: props.required,
        hasError: props.hasError,
        readOnly,
        disabled,
        canDraw,
        hasLabel: props.hasLabel,
        hasInk,
        kbFocus,
        describedBy,
        minHeightPx,
      })}>
      <PadBaseline knobProps={knobProps} />
      <PadInk
        paths={renderPadPaths(strokes, currentStroke, dimensions.width || width, dimensions.height || height)}
        penColor={penColor}
        dimensions={dimensions}
        svgProps={padSvgProps({ handleStart, handleMove, handleEnd }, canDraw, cursor)}
      />
      {canDraw && strokes.length > 0 && (
        <PadClearButton
          knobProps={knobProps}
          clearIcon={clearIcon}
          onClear={handleClear}
        />
      )}
    </SignaturePadFrame>
  );
};

export interface SignatureProps extends StringFieldProps {
  /** Base64 data URL of the signature (JSON strokes or image) */
  value?: string;
  /** Canvas width in pixels for aspect ratio (default: size-derived height × 2.5) */
  width?: number;
  /** Canvas height in pixels for aspect ratio (default: size-token field height × 3) */
  height?: number;
  /** Pen color (default derived from theme) */
  penColor?: string;
  /** Background color (default derived from theme) */
  backgroundColor?: string;
  /** Icon element for the clear button */
  clearIcon?: ReactNode;
  /** When true, renders a skeleton placeholder instead of the signature pad */
  skeleton?: boolean;
  /** When true, applies compact density (tighter layout gaps; control size unchanged) */
  compact?: boolean;
}

export const Signature = (props: SignatureProps) => {
  const {
    name,
    form: formProp,
    validators,
    label,
    labelProps,
    helperText,
    error,
    required,
    size,
    id: idProp,
    value,
    defaultValue,
    onChange,
    onBlur,
    disabled,
    readOnly,
    width,
    height,
    penColor: penColorProp,
    backgroundColor: backgroundColorProp,
    clearIcon = defaultClearIcon,
    skeleton,
    compact,
  } = props;
  const hydrationTouch = useTouchSurface();
  const { resolvedForm, knobProps, disabledState, id } = useFormField({
    form: formProp,
    id: idProp,
    compact,
  });
  const resolvedValidators = useResolvedValidators(required, validators, label, name);
  const tamaguiTheme = useTamaguiTheme();
  // SAFETY: knobProps.sizeToken is always a size-token key ($1..$N)
  const resolvedSizeToken = (size ?? knobProps.sizeToken) as SizeTokens;
  const minHeightPx = getFieldHeight(resolvedSizeToken, signatureHeightRows, hydrationTouch);
  const padHeight = height ?? minHeightPx;
  const padWidth = width ?? Math.round(padHeight * signatureAspect);

  // Render skeleton placeholder
  if (skeleton) {
    const cappedRadius = clampRadiusForLargeComponent(knobProps.borderRadius.borderRadius);
    return (
      <FieldLayout
        id={id}
        label={label}
        size={size}
        knobProps={knobProps}>
        <Skeleton
          variant="rounded"
          width="100%"
          height={minHeightPx}
          borderRadius={cappedRadius}
        />
      </FieldLayout>
    );
  }

  // SAFETY: theme color tokens resolve to CSS color strings
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the SAFETY note above
  const penColor = penColorProp ?? (tamaguiTheme.color12?.val as string | undefined) ?? 'currentColor';

  const canvasProps = {
    id,
    hasLabel: Boolean(label),
    disabled: !!disabled,
    readOnly: !!readOnly,
    width: padWidth,
    height: padHeight,
    penColor,
    backgroundColor: backgroundColorProp,
    knobProps,
    disabledSurface: disabledState.surfaceKnobProps,
    size,
    clearIcon,
  };

  if (resolvedForm === undefined || name === undefined || name === '') {
    return (
      <FieldLayout
        id={id}
        label={label}
        labelProps={labelProps}
        error={error}
        helperText={helperText}
        required={required}
        size={size}
        knobProps={knobProps}
        onBlur={onBlur}
        // FieldLayout owns the dimWhole assembly dim (keepLabel pins
        // the sibling label/helper readable) — it needs the disabled state.
        disabled={disabled}>
        <SignatureCanvasImpl
          {...canvasProps}
          value={value ?? defaultValue ?? ''}
          onValueChange={(v) => onChange?.(v)}
          error={error}
          required={required}
          hasError={hasErrorValue(error)}
        />
      </FieldLayout>
    );
  }

  return (
    <BoundFieldLayout
      form={resolvedForm}
      name={name}
      defaultValue={defaultValue}
      validators={resolvedValidators}
      id={id}
      label={label}
      labelProps={labelProps}
      error={error}
      helperText={helperText}
      required={required}
      size={size}
      knobProps={knobProps}
      onBlur={onBlur}
      disabled={disabled}>
      {(field, resolvedError) => (
        <SignatureCanvasImpl
          {...canvasProps}
          value={field.state.value ?? ''}
          onValueChange={(v) => {
            field.handleChange(v);
            onChange?.(v);
          }}
          error={resolvedError}
          required={required}
          hasError={hasErrorValue(resolvedError)}
        />
      )}
    </BoundFieldLayout>
  );
};
