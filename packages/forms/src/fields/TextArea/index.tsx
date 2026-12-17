import { containerCapProps, useTouchSurface } from '@repo/theme';
import type { ComponentProps, FocusEvent, ReactNode, Ref, RefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ColorTokens, SizeTokens, TamaguiElement } from 'tamagui';
import { Paragraph, YStack, XStack, isWeb, useTheme } from 'tamagui';

import type { BaseFieldProps } from '../../BoundFieldLayout';
import { Field, FieldLayout } from '../../FieldLayout';
import { Input as InputParts } from '../../InputParts';
import { formCommonColors } from '../../shared/color-ramps';
import {
  getFieldError,
  getFieldHeight,
  hasErrorValue,
  mergeFieldHandler,
  useFormField,
  useResolvedValidators,
} from '../../shared/utils';
import type { ThemedTextArea } from '../../themed-primitives';
import { isObjectLike, isString, themeTokenValue } from '../field-helpers';
import { InputSkeleton } from '../Input';

type TamaguiTextAreaProps = ComponentProps<typeof ThemedTextArea>;

type AnyHandler = NonNullable<ComponentProps<typeof FieldLayout>['onBlur']>;

type CountPosition = 'bottom-left' | 'bottom-right' | 'top-right';

export interface TextAreaProps extends BaseFieldProps {
  value?: string;
  defaultValue?: string;
  /** Canonical change contract: emits the string value. */
  onChange?: (value: string) => void;
  /** @deprecated Use onChange. Still fires from the same emit site. */
  onChangeText?: (text: string) => void;
  onBlur?: AnyHandler;
  placeholder?: string;
  textAreaProps?: Omit<TamaguiTextAreaProps, 'value' | 'id' | 'onChange' | 'onChangeText'>;
  numberOfLines?: number;
  maxLength?: number;
  showCount?: boolean;
  autoResize?: boolean;
  minRows?: number;
  maxRows?: number;
  countPosition?: CountPosition;
  /** Ref forwarded to the underlying textarea element */
  textAreaRef?: Ref<unknown>;
  /** Rendered inside the positioning wrapper, after the textarea box (useful for overlays like mention suggestions) */
  renderOverlay?: () => ReactNode;
  /** When true, renders a skeleton placeholder instead of the textarea */
  skeleton?: boolean;
  /** When true, applies compact density (tighter layout gaps; control size unchanged) */
  compact?: boolean;
}

const hasText = (value: string | undefined): value is string => value !== undefined && value !== '';

/** Hands a node to a consumer ref of either kind (callback or object). */
const assignRef = (ref: Ref<unknown> | undefined, node: TamaguiElement | null) => {
  if (ref == null) {
    return;
  }
  if ('current' in ref) {
    ref.current = node;
  } else {
    ref(node);
  }
};

const characterCountLabel = (safeLength: number, maxLength: number | undefined): string => {
  if (maxLength == null) {
    return `${safeLength} characters`;
  }
  const remaining = maxLength - safeLength;
  return remaining < 0
    ? `${Math.abs(remaining)} over the ${maxLength} character limit`
    : `${remaining} remaining of ${maxLength}`;
};

/** Live "n/max" (or "n characters") line, inside the box at the bottom or above it at the top. */
const CharacterCount = ({
  length,
  maxLength,
  countPosition,
  countId,
  countLive,
}: {
  length: number;
  maxLength?: number;
  countPosition: CountPosition;
  countId?: string;
  countLive: boolean;
}) => {
  const safeLength = Math.max(0, length);
  const isOverLimit = maxLength != null && maxLength - safeLength < 0;
  const text = maxLength == null ? `${safeLength} characters` : `${safeLength}/${maxLength}`;
  return (
    <XStack
      justifyContent={countPosition.endsWith('right') ? 'flex-end' : 'flex-start'}
      pointerEvents="none"
      {...(countPosition.startsWith('top')
        ? { marginBottom: '$2' }
        : {
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            paddingHorizontal: '$3',
            paddingBottom: '$2',
          })}>
      <Paragraph
        {...(hasText(countId) ? { id: countId } : undefined)}
        size="$2"
        color={isOverLimit ? formCommonColors.error : formCommonColors.muted}
        aria-label={characterCountLabel(safeLength, maxLength)}
        aria-live={countLive ? 'polite' : 'off'}
        aria-atomic="true">
        {text}
      </Paragraph>
    </XStack>
  );
};

/** Row/height sizing: auto-resize bounds, an explicit `numberOfLines`, or the `minRows` default. */
const resizeStyleFor = ({
  autoResize,
  autoHeight,
  minHeightPx,
  maxHeightPx,
  numberOfLines,
  minRows,
  lineHeightFor,
}: {
  autoResize: boolean;
  autoHeight: number | undefined;
  minHeightPx: number;
  maxHeightPx: number;
  numberOfLines: number | undefined;
  minRows: number;
  lineHeightFor: (rows: number) => number;
}) => {
  if (autoResize) {
    return {
      minHeight: minHeightPx,
      maxHeight: maxHeightPx,
      ...(autoHeight === undefined ? undefined : { height: autoHeight }),
      overflow: autoHeight !== undefined && autoHeight >= maxHeightPx ? ('scroll' as const) : ('hidden' as const),
    };
  }
  if (numberOfLines !== undefined && numberOfLines !== 0) {
    return { numberOfLines, minHeight: lineHeightFor(numberOfLines) };
  }
  return { numberOfLines: minRows, minHeight: minHeightPx };
};

interface AutoResizeInput {
  autoResize: boolean;
  minHeightPx: number;
  maxHeightPx: number;
  textAreaNodeRef: RefObject<TamaguiElement | null>;
  /** The text itself is the trigger: every value change re-measures the box. */
  watched: readonly [string | undefined, string | undefined];
}

/** Web: measure scrollHeight after each change; native: follow onContentSizeChange. */
const useAutoResize = ({ autoResize, minHeightPx, maxHeightPx, textAreaNodeRef, watched }: AutoResizeInput) => {
  const [watchedValue, watchedDefault] = watched;
  const [autoHeight, setAutoHeight] = useState<number | undefined>();

  const measureAndResize = useCallback(() => {
    if (!autoResize || !isWeb) {
      return;
    }
    const textAreaElement = textAreaNodeRef.current;
    if (!(textAreaElement instanceof HTMLTextAreaElement)) {
      return;
    }
    textAreaElement.style.height = 'auto';
    const clamped = Math.min(Math.max(textAreaElement.scrollHeight, minHeightPx), maxHeightPx);
    textAreaElement.style.height = `${clamped}px`;
    setAutoHeight(clamped);
  }, [autoResize, minHeightPx, maxHeightPx, textAreaNodeRef]);

  useEffect(() => {
    if (autoResize && isWeb) {
      requestAnimationFrame(measureAndResize);
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the text itself is the trigger: every value change re-measures the box
  }, [autoResize, measureAndResize, watchedValue, watchedDefault]);

  const handleContentSizeChange = useCallback(
    (e: { nativeEvent: { contentSize: { height: number } } }) => {
      const contentHeight = autoResize ? e.nativeEvent?.contentSize?.height : undefined;
      if (contentHeight != null) {
        setAutoHeight(Math.min(Math.max(contentHeight, minHeightPx), maxHeightPx));
      }
    },
    [autoResize, minHeightPx, maxHeightPx],
  );

  return { autoHeight, measureAndResize, handleContentSizeChange };
};

/** Platform text-area props: web disables native resize; both keep the consumer style and count padding. */
const textAreaPlatformProps = (
  textAreaProps: TextAreaProps['textAreaProps'],
  bodyFontWeight: string | number | undefined,
  countInside: boolean,
) => {
  const consumerStyleProp = textAreaProps?.style;
  // SAFETY: a consumer `style` reaching a text input is a style object; the registered-style number brand in StyleProp is never passed here.
  const consumerStyle = (isObjectLike(consumerStyleProp) ? consumerStyleProp : undefined) as object | undefined;
  // Consumer `style` ejects after the field's own (fontWeight is inline so it
  // beats the size atomic in the stylesheet, RM-TXT-6).
  const baseStyle = {
    ...(bodyFontWeight == null ? undefined : { fontWeight: bodyFontWeight }),
    ...consumerStyle,
  };
  // Polaris multiline: no native resize (Box clips it). Primer
  // vertical resize is the autoResize=false fallback only when
  // the host does not clip — we keep none so the inset ring
  // and overflow:hidden stay intact.
  const style = isWeb ? { resize: 'none' as const, overflowWrap: 'anywhere' as const, ...baseStyle } : baseStyle;
  return { style, ...(countInside ? { paddingBottom: '$5' } : undefined) };
};

interface TextAreaStateInput {
  disabled: boolean | undefined;
  readOnly: boolean | undefined;
  required: boolean | undefined;
  hasError: boolean;
  maxLength: number | undefined;
  placeholder: string | undefined;
  countId: string | undefined;
  id: string | undefined;
  isControlled: boolean;
  textValue: string | undefined;
}

/** Disabled / read-only / aria / value attributes of the textarea element. */
const textAreaStateProps = ({
  disabled,
  readOnly,
  required,
  hasError,
  maxLength,
  placeholder,
  countId,
  id,
  isControlled,
  textValue,
}: TextAreaStateInput) => ({
  ...(maxLength == null ? undefined : { maxLength }),
  ...(placeholder === undefined ? undefined : { placeholder }),
  disabled,
  readOnly: readOnly === true,
  ...(disabled ? { cursor: 'not-allowed' as const } : undefined),
  ...(readOnly ? { 'aria-readonly': true } : undefined),
  'aria-required': required ? true : undefined,
  'aria-invalid': hasError ? true : undefined,
  'aria-multiline': 'true' as const,
  ...(hasText(countId) ? { 'aria-describedby': countId } : undefined),
  id,
  ...(isControlled ? { value: textValue } : { defaultValue: textValue }),
});

type CountRenderer = (length: number) => ReactNode;

interface TextAreaControlProps {
  state: Omit<TextAreaStateInput, 'hasError' | 'textValue'>;
  knobProps: ReturnType<typeof useFormField>['knobProps'];
  textAreaProps: TextAreaProps['textAreaProps'];
  bindTextArea: (node: TamaguiElement | null) => void;
  placeholderTextColor: ColorTokens;
  resizeStyle: ReturnType<typeof resizeStyleFor>;
  platformProps: ReturnType<typeof textAreaPlatformProps>;
  onContentSizeChange: ReturnType<typeof useAutoResize>['handleContentSizeChange'] | undefined;
  setCountLive: (live: boolean) => void;
  showCharacterCount: boolean;
  countPosition: CountPosition;
  countInside: boolean;
  renderCount: CountRenderer;
  countFrom: (textValue: string | undefined) => number;
  renderOverlay: TextAreaProps['renderOverlay'];
  textValue: string | undefined;
  hasError: boolean;
  onTextChange: (text: string) => void;
}

/** The count line, textarea box, and overlay for one render of the field. */
const TextAreaControl = (props: TextAreaControlProps) => {
  const {
    state,
    knobProps,
    textAreaProps,
    bindTextArea,
    placeholderTextColor,
    resizeStyle,
    platformProps,
    onContentSizeChange,
    setCountLive,
    showCharacterCount,
    countPosition,
    countInside,
    renderCount,
    countFrom,
    renderOverlay,
    textValue,
    hasError,
    onTextChange,
  } = props;
  return (
    <>
      {showCharacterCount && countPosition.startsWith('top') && renderCount(countFrom(textValue))}
      <YStack
        position="relative"
        width="100%">
        <InputParts.Box
          height="auto"
          width="100%"
          alignItems="stretch"
          {...knobProps.containerRadius}
          {...containerCapProps('TextArea', knobProps.borderRadius.borderRadius, knobProps.space)}
          cursor={state.disabled ? 'not-allowed' : 'text'}
          theme={hasError ? 'error' : undefined}
          // Box owns the disabled chrome wash (value text stays >= AA);
          // the old 0.5 whole-box dim dropped text under the floor.
          disabled={state.disabled}>
          <InputParts.TextArea
            innerRef={bindTextArea}
            size={knobProps.sizeToken}
            {...knobProps.body}
            // fontWeight after size, and baked into ThemedTextArea's size
            // variant: Tamagui's size atomic otherwise pins 400 (RM-TXT-6).
            fontWeight={knobProps.body.fontWeight}
            // T-VALUE: entered text stays the full ramp. textAccent honors
            // on the FieldLayout helper, not here.
            color="$color"
            backgroundColor="transparent"
            borderWidth={0}
            borderColor="transparent"
            {...resizeStyle}
            multiline
            {...textAreaProps}
            {...platformProps}
            placeholderTextColor={placeholderTextColor}
            {...textAreaStateProps({ ...state, hasError, textValue })}
            onFocus={(e: FocusEvent<HTMLDivElement>) => {
              setCountLive(true);
              textAreaProps?.onFocus?.(e);
            }}
            onChangeText={onTextChange}
            {...(onContentSizeChange ? { onContentSizeChange } : undefined)}
            onBlur={(e: FocusEvent<HTMLDivElement>) => {
              setCountLive(false);
              textAreaProps?.onBlur?.(e);
            }}
          />
        </InputParts.Box>
        {countInside && renderCount(countFrom(textValue))}
        {renderOverlay?.()}
      </YStack>
    </>
  );
};

const usePlaceholderColor = () => {
  const theme = useTheme();
  // SAFETY: theme values are resolved color strings; the prop type lists only color tokens but RN/RN-web accept any color string
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
  return (themeTokenValue(theme, 'placeholderColor') ?? formCommonColors.muted) as ColorTokens;
};

const useCharCount = (initial: string | undefined) => {
  const [charCount, setCharCount] = useState(() => (initial ?? '').length);
  const [countLive, setCountLive] = useState(false);
  return { charCount, setCharCount, countLive, setCountLive };
};

/** Keeps our own handle for measuring while still handing the node to the consumer's ref. */
const useTextAreaHandle = (textAreaRefProp: TextAreaProps['textAreaRef']) => {
  const textAreaNodeRef = useRef<TamaguiElement | null>(null);
  const bindTextArea = useCallback(
    (node: TamaguiElement | null) => {
      textAreaNodeRef.current = node;
      assignRef(textAreaRefProp, node);
    },
    [textAreaRefProp],
  );
  return { textAreaNodeRef, bindTextArea };
};

interface TextAreaFrameInput {
  form: TextAreaProps['form'];
  id: TextAreaProps['id'];
  compact: TextAreaProps['compact'];
  required: TextAreaProps['required'];
  validators: TextAreaProps['validators'];
  label: TextAreaProps['label'];
  name: TextAreaProps['name'];
}

const useTextAreaFrame = ({ form, id: idProp, compact, required, validators, label, name }: TextAreaFrameInput) => {
  const hydrationTouch = useTouchSurface();
  const { resolvedForm, knobProps, id } = useFormField({ form, id: idProp, compact });
  const resolvedValidators = useResolvedValidators(required, validators, label, name);
  return { hydrationTouch, resolvedForm, knobProps, id, resolvedValidators };
};

interface TextAreaMetricsInput {
  resolvedSize: SizeTokens;
  minRows: number;
  maxRows: number;
  hydrationTouch: boolean;
  showCount: boolean | undefined;
  maxLength: number | undefined;
  id: string | undefined;
}

const textAreaMetrics = ({
  resolvedSize,
  minRows,
  maxRows,
  hydrationTouch,
  showCount,
  maxLength,
  id,
}: TextAreaMetricsInput) => {
  // Polaris/GOV.UK: a declared limit always surfaces a live count. Explicit
  // `showCount={false}` ejects.
  const showCharacterCount = showCount ?? maxLength != null;
  return {
    minHeightPx: getFieldHeight(resolvedSize, minRows === 0 ? 3 : minRows, hydrationTouch),
    maxHeightPx: getFieldHeight(resolvedSize, maxRows, hydrationTouch),
    showCharacterCount,
    countId: showCharacterCount && hasText(id) ? `${id}-count` : undefined,
  };
};

/** Placeholder color, character-count state and the forwarded textarea handle. */
const useTextAreaState = (initialValue: string | undefined, textAreaRefProp: TextAreaProps['textAreaRef']) => {
  const placeholderTextColor = usePlaceholderColor();
  const count = useCharCount(initialValue);
  const handle = useTextAreaHandle(textAreaRefProp);
  return { placeholderTextColor, ...count, ...handle };
};

export const TextArea = (props: TextAreaProps) => {
  const {
    name,
    form: formProp,
    validators,
    label,
    labelProps,
    helperText,
    error,
    required,
    disabled,
    readOnly,
    size,
    id: idProp,
    value,
    defaultValue,
    onChange,
    // oxlint-disable-next-line typescript/no-deprecated -- `onChangeText` is a supported alias that must keep firing alongside `onChange`
    onChangeText,
    onBlur,
    placeholder,
    textAreaProps,
    numberOfLines,
    maxLength,
    showCount,
    autoResize = false,
    minRows = 3,
    maxRows = 10,
    countPosition = 'bottom-right',
    textAreaRef: textAreaRefProp,
    renderOverlay,
    skeleton,
    compact,
  } = props;
  const { hydrationTouch, resolvedForm, knobProps, id, resolvedValidators } = useTextAreaFrame({
    form: formProp,
    id: idProp,
    compact,
    required,
    validators,
    label,
    name,
  });
  const { placeholderTextColor, charCount, setCharCount, countLive, setCountLive, textAreaNodeRef, bindTextArea } =
    useTextAreaState(value ?? defaultValue, textAreaRefProp);

  // SAFETY: knobProps.sizeToken is always a Tamagui size token; the cast only narrows its string type.
  const resolvedSize = (size ?? knobProps.sizeToken) as SizeTokens;
  const { minHeightPx, maxHeightPx, showCharacterCount, countId } = textAreaMetrics({
    resolvedSize,
    minRows,
    maxRows,
    hydrationTouch,
    showCount,
    maxLength,
    id,
  });

  const { autoHeight, measureAndResize, handleContentSizeChange } = useAutoResize({
    autoResize,
    minHeightPx,
    maxHeightPx,
    textAreaNodeRef,
    watched: [value, defaultValue],
  });

  const layoutBind = {
    id,
    label,
    labelProps,
    helperText,
    required,
    disabled,
    size: resolvedSize,
    knobProps,
    placeholder,
  };

  if (skeleton) {
    return (
      <InputSkeleton
        layout={layoutBind}
        error={error}
        size={resolvedSize}
        height={minHeightPx}
        radius={knobProps.containerRadius}
      />
    );
  }

  const isControlled = value !== undefined;
  const isFormBound = resolvedForm !== undefined && hasText(name);
  const countInside = showCharacterCount && countPosition.startsWith('bottom');

  // Count from the live value whenever an upstream source drives the field
  // (controlled `value` prop or TanStack field state): the mount-only
  // charCount state froze counts for values applied after first paint
  // (create-mode seeding, setFieldValue). Uncontrolled standalone keeps the
  // keystroke-fed local state (its defaultValue never changes underneath).
  const countFrom = (textValue: string | undefined) =>
    isControlled || isFormBound ? (textValue ?? '').length : charCount;

  const control: Omit<TextAreaControlProps, 'textValue' | 'hasError' | 'onTextChange'> = {
    state: { disabled, readOnly, required, maxLength, placeholder, countId, id, isControlled },
    knobProps,
    textAreaProps,
    bindTextArea,
    placeholderTextColor,
    resizeStyle: resizeStyleFor({
      autoResize,
      autoHeight,
      minHeightPx,
      maxHeightPx,
      numberOfLines,
      minRows,
      lineHeightFor: (rows) => getFieldHeight(resolvedSize, rows, hydrationTouch),
    }),
    platformProps: textAreaPlatformProps(textAreaProps, knobProps.body.fontWeight, countInside),
    onContentSizeChange: autoResize && !isWeb ? handleContentSizeChange : undefined,
    setCountLive,
    showCharacterCount,
    countPosition,
    countInside,
    renderCount: (length) => (
      <CharacterCount
        length={length}
        maxLength={maxLength}
        countPosition={countPosition}
        countId={countId}
        countLive={countLive}
      />
    ),
    countFrom,
    renderOverlay,
  };

  const commitText = (text: string, handleChange?: (text: string) => void) => {
    if (disabled || readOnly) {
      return;
    }
    setCharCount(text.length);
    handleChange?.(text);
    onChange?.(text);
    onChangeText?.(text);
    measureAndResize();
  };

  if (!resolvedForm || name === undefined || name === '') {
    return (
      <FieldLayout
        {...layoutBind}
        error={error}
        onBlur={onBlur}>
        <InputParts
          size={resolvedSize}
          {...(hasErrorValue(error) ? { theme: 'error' } : undefined)}>
          <TextAreaControl
            {...control}
            textValue={value ?? defaultValue}
            hasError={hasErrorValue(error)}
            onTextChange={(text) => {
              commitText(text);
            }}
          />
        </InputParts>
      </FieldLayout>
    );
  }

  return (
    <Field
      form={resolvedForm}
      name={name}
      defaultValue={defaultValue}
      validators={resolvedValidators}>
      {(field) => {
        const resolvedError = getFieldError(field, error);
        const fieldValue: unknown = field.state.value;
        return (
          <FieldLayout
            {...layoutBind}
            error={resolvedError}
            onBlur={mergeFieldHandler(field, 'handleBlur', onBlur)}>
            <InputParts
              size={resolvedSize}
              {...(hasErrorValue(resolvedError) ? { theme: 'error' } : undefined)}>
              <TextAreaControl
                {...control}
                textValue={isString(fieldValue) ? fieldValue : undefined}
                hasError={hasErrorValue(resolvedError)}
                onTextChange={(text) => {
                  commitText(text, (next) => {
                    // SAFETY: the field is bound to this textarea's string value, so handleChange accepts the string it is given.
                    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the field API's value type is erased to `never` for a form of unknown shape
                    field.handleChange(next as never);
                  });
                }}
              />
            </InputParts>
          </FieldLayout>
        );
      }}
    </Field>
  );
};
