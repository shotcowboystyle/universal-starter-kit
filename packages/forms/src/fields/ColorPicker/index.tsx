import { useResolvedKnobs, useChartPalette, normalizeToHex } from '@repo/theme';
import type { DeepKeys, DeepValue } from '@tanstack/form-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import { View, XStack, YStack, isWeb, useTheme } from 'tamagui';
import type { Popover, TamaguiElement } from 'tamagui';

import { Button } from '../../Button';
import { Field, FieldLayout } from '../../FieldLayout';
import type { FormFieldProps } from '../../FieldLayout';
// oxlint-disable-next-line react-doctor/no-barrel-import -- generated index of the few icons this package uses (tamagui CLI); pickers' tests mock it as one module
import { Pipette } from '../../icons/lucide';
import { Input as InputParts } from '../../InputParts';
import { t } from '../../shared/t';
import { useStandaloneValue } from '../../shared/use-standalone-value';
import { getFieldError, mergeFieldHandler, useFormField, useResolvedValidators } from '../../shared/utils';
import { Skeleton } from '../../Skeleton';
import type { FieldComponentProps, Validator } from '../../types';

import { hexAlphaByte, hexToHsv, hexToRgb, hsvToHex, normalizeHex, parseHex, rgbExtent, rgbToHex } from './color';
import {
  AlphaStrip,
  CHIP_PX,
  ColorPickerInputTrigger,
  ColorPickerPopoverShell,
  HueStrip,
  PresetSwatches,
  SWATCH_PX,
  SaturationPanel,
  binaryRadius,
} from './parts';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type InputProps = ComponentProps<typeof InputParts.Area>;

type ColorFormat = 'hex' | 'rgb' | 'hsl';

export type ColorPickerProps<
  TParentData = unknown,
  TName extends DeepKeys<TParentData> = DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>> | undefined = undefined,
  TFormValidator extends Validator<TParentData> | undefined = undefined,
  TData extends DeepValue<TParentData, TName> = DeepValue<TParentData, TName>,
> = Omit<
  FormFieldProps<TParentData, TName, TFieldValidator, TFormValidator, TData>,
  // "onChange": FormFieldProps carries the DOM ChangeEventHandler from
  // YStackProps; this field exposes a canonical value callback instead.
  'children' | 'field' | 'onChange'
> &
  Partial<Omit<FieldComponentProps<TParentData, TName, TFieldValidator, TFormValidator, TData>, 'children'>> & {
    readOnly?: boolean;
    format?: ColorFormat;
    showAlpha?: boolean;
    presetColors?: string[];
    placeholder?: string;
    inputProps?: Omit<InputProps, 'value' | 'onChangeText' | 'ref'>;
    /** Controlled value (for standalone usage without form) */
    value?: string;
    /**
     * Canonical change handler, consistent with the rest of the field family.
     * Fires in both standalone and form mode. Prefer this over `onValueChange`.
     */
    onChange?: (value: string) => void;
    /** @deprecated Use `onChange` instead. */
    onValueChange?: (value: string) => void;
    /** When true, renders a skeleton placeholder instead of the color picker */
    skeleton?: boolean;
    /** When true, applies compact density (tighter layout gaps; control size unchanged) */
    compact?: boolean;
  };

// ---------------------------------------------------------------------------
// Default preset colors
// ---------------------------------------------------------------------------

// oxlint-disable-next-line anti-slop/no-unknown-parameters, anti-slop/no-runtime-typeof -- parse boundary: tamagui theme values are untyped (`any`); only string colors are usable
const asColor = (val: unknown): string | undefined => (typeof val === 'string' ? val : undefined);

const useThemePresetColors = (): string[] => {
  const palette = useChartPalette();
  const theme = useTheme();
  return useMemo(() => {
    const raw = [
      ...palette.categorical.slice(0, 8),
      palette.semantic.error,
      palette.semantic.success,
      palette.semantic.warning,
      asColor(theme.color12?.val),
      asColor(theme.color8?.val),
      asColor(theme.color1?.val),
    ];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const color of raw) {
      const key = color === undefined ? undefined : normalizeToHex(color)?.toUpperCase();
      if (key !== undefined && key !== '' && !seen.has(key)) {
        seen.add(key);
        out.push(key);
      }
    }
    return out;
  }, [palette, theme.color12, theme.color8, theme.color1]);
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Hue in degrees (0–360) from the channel extent; the dominant channel picks the sector. */
const hueFromExtent = ({ r1, g1, b1, max, d }: ReturnType<typeof rgbExtent>): number => {
  switch (max) {
    case r1: {
      return ((g1 - b1) / d + (g1 < b1 ? 6 : 0)) * 60;
    }
    case g1: {
      return ((b1 - r1) / d + 2) * 60;
    }
    default: {
      return ((r1 - g1) / d + 4) * 60;
    }
  }
};

const rgbToHsl = (r: number, g: number, b: number) => {
  const extent = rgbExtent(r, g, b);
  const { max, min, d } = extent;
  const l = (max + min) / 2;
  if (d === 0) {
    return { h: 0, s: 0, l: Math.round(l * 100) };
  }
  const s = d / (1 - Math.abs(2 * l - 1));
  return {
    h: Math.round(hueFromExtent(extent)),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
};

const hslToRgb = (h: number, s: number, l: number) => {
  const h1 = ((h % 360) + 360) % 360;
  const s1 = clamp(s, 0, 100) / 100;
  const l1 = clamp(l, 0, 100) / 100;

  if (s1 === 0) {
    const gray = Math.round(l1 * 255);
    return { r: gray, g: gray, b: gray };
  }

  const c = (1 - Math.abs(2 * l1 - 1)) * s1;
  const x = c * (1 - Math.abs(((h1 / 60) % 2) - 1));
  const m = l1 - c / 2;

  let rp = 0;
  let gp = 0;
  let bp = 0;

  if (h1 < 60) {
    rp = c;
    gp = x;
  } else if (h1 < 120) {
    rp = x;
    gp = c;
  } else if (h1 < 180) {
    gp = c;
    bp = x;
  } else if (h1 < 240) {
    gp = x;
    bp = c;
  } else if (h1 < 300) {
    rp = x;
    bp = c;
  } else {
    rp = c;
    bp = x;
  }

  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255),
  };
};

interface ParsedColor {
  hex: string;
  alpha: number;
  isValid: boolean;
}

const COLOR_FN = /^(?<name>rgba?|hsla?)\((?<args>[^()]*)\)$/iu;
const UNSIGNED_INT = /^\d+$/u;
const UNSIGNED_NUM = /^(?:\d+|\d*\.\d+)$/u;
const SIGNED_NUM = /^-?(?:\d+|\d*\.\d+)$/u;

/** Split `rgb(...)` / `hsl(...)` (and the `a` forms) into 3–4 trimmed arguments. */
const colorFnArgs = (raw: string, fn: 'rgb' | 'hsl'): string[] | null => {
  const groups = COLOR_FN.exec(raw)?.groups;
  if (!groups?.name.toLowerCase().startsWith(fn)) {
    return null;
  }
  const args = groups.args.split(',').map((arg) => arg.trim());
  return args.length === 3 || args.length === 4 ? args : null;
};

const percentValue = (arg: string): string | null => {
  const num = arg.endsWith('%') ? arg.slice(0, -1) : '';
  return UNSIGNED_NUM.test(num) ? num : null;
};

const alphaFromArg = (arg: string | undefined): number =>
  arg === undefined ? 100 : clamp(Math.round(Number(arg) * 100), 0, 100);

const INVALID_COLOR: ParsedColor = { hex: '', alpha: 100, isValid: false };

const isOptionalAlpha = (arg: string | undefined): boolean => arg === undefined || UNSIGNED_NUM.test(arg);

const parseRgbFn = (raw: string): ParsedColor => {
  const args = colorFnArgs(raw, 'rgb');
  if (args === null) {
    return INVALID_COLOR;
  }
  const [rArg, gArg, bArg] = args;
  const aArg = args.at(3);
  if (![rArg, gArg, bArg].every((arg) => UNSIGNED_INT.test(arg)) || !isOptionalAlpha(aArg)) {
    return INVALID_COLOR;
  }
  const r = clamp(Number(rArg), 0, 255);
  const g = clamp(Number(gArg), 0, 255);
  const b = clamp(Number(bArg), 0, 255);
  return { hex: rgbToHex(r, g, b), alpha: alphaFromArg(aArg), isValid: true };
};

const parseHslFn = (raw: string): ParsedColor => {
  const args = colorFnArgs(raw, 'hsl');
  if (args === null) {
    return INVALID_COLOR;
  }
  const [hArg, sArg, lArg] = args;
  const aArg = args.at(3);
  const sNum = percentValue(sArg);
  const lNum = percentValue(lArg);
  if (!SIGNED_NUM.test(hArg) || sNum === null || lNum === null || !isOptionalAlpha(aArg)) {
    return INVALID_COLOR;
  }
  const { r, g, b } = hslToRgb(Number(hArg), clamp(Number(sNum), 0, 100), clamp(Number(lNum), 0, 100));
  return { hex: rgbToHex(r, g, b), alpha: alphaFromArg(aArg), isValid: true };
};

const parseColorValue = (value: string | undefined, format: ColorFormat): ParsedColor => {
  const raw = value?.trim() ?? '';
  if (raw === '') {
    return { hex: '', alpha: 100, isValid: true };
  }
  if (format === 'rgb') {
    return parseRgbFn(raw);
  }
  if (format === 'hsl') {
    return parseHslFn(raw);
  }
  const parsed = parseHex(raw);
  if (!parsed) {
    return INVALID_COLOR;
  }
  return { hex: rgbToHex(parsed.r, parsed.g, parsed.b), alpha: parsed.alpha, isValid: true };
};

const formatAlpha = (alpha: number): string => String(Number((alpha / 100).toFixed(2)));

const serializeColorValue = (hex: string, format: ColorFormat, alpha: number, includeAlpha: boolean): string => {
  if (!hex) {
    return '';
  }
  if (format === 'hex') {
    const rgb = normalizeHex(hex);
    if (includeAlpha) {
      return `${rgb}${hexAlphaByte(alpha)}`;
    }
    return rgb;
  }

  const rgb = hexToRgb(hex);
  if (!rgb) {
    return '';
  }

  if (format === 'rgb') {
    if (includeAlpha) {
      return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${formatAlpha(alpha)})`;
    }
    return `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
  }

  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  if (includeAlpha) {
    return `hsla(${hsl.h}, ${hsl.s}%, ${hsl.l}%, ${formatAlpha(alpha)})`;
  }
  return `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`;
};

// ---------------------------------------------------------------------------
// ColorBody — orchestrates the picker panel inside the popover
// ---------------------------------------------------------------------------

interface ColorBodyProps {
  hue: number;
  saturation: number;
  value: number;
  alpha: number;
  selectedColor: string;
  showAlpha: boolean;
  presetColors: string[];
  onChangeHue: (h: number) => void;
  onChangeSV: (s: number, v: number) => void;
  onChangeAlpha: (a: number) => void;
  onHexInput: (hex: string, alpha?: number) => void;
  onSelectPreset: (color: string) => void;
}

const panelSizeMap = new Map([
  ['small', 160],
  ['medium', 192],
  ['large', 224],
]);

const unrecognizedColorError = (format: ColorFormat): string =>
  t('Color must be a recognized {{format}} value', { format: format.toUpperCase() });

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

const hasEyeDropperApi = (): boolean => typeof window !== 'undefined' && 'EyeDropper' in window;

/** Open the browser EyeDropper; resolves null when unsupported or the user cancels. */
const pickWithEyeDropper = async (): Promise<string | null> => {
  if (typeof window === 'undefined' || !('EyeDropper' in window)) {
    return null;
  }
  try {
    // SAFETY: `'EyeDropper' in window` was checked above; the DOM lib does not type the EyeDropper API yet
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the SAFETY note above
    const { EyeDropper } = window as Window & { EyeDropper: EyeDropperCtor };
    const result = await new EyeDropper().open();
    return result.sRGBHex.toUpperCase();
  } catch {
    // user cancelled
    return null;
  }
};

/** Parse typed hex text into the committed hex plus an alpha byte when 8 digits were typed. */
const parseHexDraft = (text: string): { hex: string; alpha: number | undefined } | null => {
  const normalized = text.startsWith('#') ? text : `#${text}`;
  const parsed = parseHex(normalized);
  if (!parsed) {
    return null;
  }
  const hasAlphaByte = normalized.slice(1).length === 8;
  return { hex: rgbToHex(parsed.r, parsed.g, parsed.b), alpha: hasAlphaByte ? parsed.alpha : undefined };
};

/** The hex text box draft: mirrors the committed color unless the user is mid-edit. */
const useHexDraft = (selectedColor: string, onHexInput: ColorBodyProps['onHexInput']) => {
  const [hexInputValue, setHexInputValue] = useState(selectedColor);
  const [hexEditing, setHexEditing] = useState(false);
  // oxlint-disable-next-line react-doctor/no-derived-state-effect -- mirrors the committed color into the draft once editing stops
  useEffect(() => {
    // Don't rewrite the field while the user is typing — a partial entry like
    // "#112" would commit as a 3-digit hex and clobber the rest of the input.
    if (hexEditing) {
      return;
    }
    // oxlint-disable-next-line react/set-state-in-effect, react-doctor/no-chain-state-updates, react-doctor/no-derived-state -- mirrors the committed color into the hex draft only once the user stops editing
    setHexInputValue(selectedColor);
  }, [selectedColor, hexEditing]);

  const handleHexChange = useCallback(
    (text: string) => {
      setHexInputValue(text);
      const draft = parseHexDraft(text);
      if (draft) {
        onHexInput(draft.hex, draft.alpha);
      }
    },
    [onHexInput],
  );
  return { hexInputValue, setHexEditing, handleHexChange };
};

const ColorBodyPickers = ({
  hue,
  saturation,
  value,
  alpha,
  showAlpha,
  panelSize,
  onChangeHue,
  onChangeSV,
  onChangeAlpha,
}: Pick<
  ColorBodyProps,
  'hue' | 'saturation' | 'value' | 'alpha' | 'showAlpha' | 'onChangeHue' | 'onChangeSV' | 'onChangeAlpha'
> & { panelSize: number }) => {
  const { knobProps } = useResolvedKnobs({ compact: true });
  return (
    <XStack
      {...knobProps.gap}
      alignItems="stretch">
      <SaturationPanel
        hue={hue}
        saturation={saturation}
        value={value}
        onChangeSV={onChangeSV}
        size={panelSize}
      />
      <HueStrip
        hue={hue}
        onChangeHue={onChangeHue}
        height={panelSize}
        orientation="vertical"
      />
      {showAlpha && (
        <AlphaStrip
          hue={hue}
          saturation={saturation}
          value={value}
          alpha={alpha}
          onChangeAlpha={onChangeAlpha}
          height={panelSize}
          orientation="vertical"
        />
      )}
    </XStack>
  );
};

const ColorBody = (props: ColorBodyProps) => {
  const {
    hue,
    saturation,
    value,
    alpha,
    selectedColor,
    showAlpha,
    presetColors,
    onChangeHue,
    onChangeSV,
    onChangeAlpha,
    onHexInput,
    onSelectPreset,
  } = props;
  const { knobProps } = useResolvedKnobs({ compact: true });
  const panelSize = panelSizeMap.get(knobProps.size) ?? 192;
  const previewSize = SWATCH_PX.get(knobProps.size) ?? 24;
  const { hexInputValue, setHexEditing, handleHexChange } = useHexDraft(selectedColor, onHexInput);

  const handleEyeDropper = useCallback(async () => {
    const picked = await pickWithEyeDropper();
    if (picked !== null) {
      onHexInput(picked);
    }
  }, [onHexInput]);

  return (
    <YStack
      {...knobProps.gap}
      {...knobProps.panelPadding}
      data-testid="color-picker-panel"
      data-dismiss-class="compose">
      <ColorBodyPickers
        hue={hue}
        saturation={saturation}
        value={value}
        alpha={alpha}
        showAlpha={showAlpha}
        panelSize={panelSize}
        onChangeHue={onChangeHue}
        onChangeSV={onChangeSV}
        onChangeAlpha={onChangeAlpha}
      />

      <PresetSwatches
        presetColors={presetColors}
        selectedColor={selectedColor}
        onSelect={(color) => {
          if (color !== null) {
            onSelectPreset(color);
          }
        }}
      />

      <XStack
        {...knobProps.gap}
        alignItems="center">
        <View
          width={previewSize}
          height={previewSize}
          borderRadius={binaryRadius(knobProps.pointy, previewSize)}
          borderWidth={1}
          borderColor="color10"
          backgroundColor={selectedColor}
          flexShrink={0}
        />
        <InputParts
          size={knobProps.sizeToken}
          flex={1}>
          <InputParts.Box>
            <InputParts.Area
              value={hexInputValue}
              onChangeText={handleHexChange}
              onFocus={() => {
                setHexEditing(true);
              }}
              onBlur={() => {
                setHexEditing(false);
              }}
              placeholder="#000000"
              maxLength={showAlpha ? 9 : 7}
            />
          </InputParts.Box>
        </InputParts>
        {hasEyeDropperApi() && (
          <Button
            size={knobProps.sizeToken}
            chromeless
            icon=<Pipette size={CHIP_PX.get(knobProps.size) ?? 18} />
            onPress={() => {
              void handleEyeDropper();
            }}
            cursor="pointer"
            aria-label={t('Eyedropper')}
            opacity="hover:0.7"
          />
        )}
      </XStack>
    </YStack>
  );
};

interface ColorPickerControlProps {
  value: string;
  format: ColorFormat;
  showAlpha: boolean;
  presetColors: string[];
  placeholder: string;
  disabled?: boolean;
  readOnly?: boolean;
  inputProps?: Omit<InputProps, 'value' | 'onChangeText' | 'ref'>;
  hasError: boolean;
  required?: boolean;
  id?: string;
  hasLabel?: boolean;
  /** Field label as plain text, for the native trigger announcement. */
  a11yLabel?: string;
  helperText?: string;
  onValueChange: (value: string) => void;
  onBlurControl?: () => void;
}

const describedByFor = (id: string | undefined, helperText: string | undefined, hasError: boolean) => {
  const hasId = id !== undefined && id !== '';
  const ids: string[] = [];
  if (hasId && helperText !== undefined && helperText !== '') {
    ids.push(`${id}-description`);
  }
  if (hasId && hasError) {
    ids.push(`${id}-error`);
  }
  return ids.length > 0 ? ids.join(' ') : undefined;
};

const CLOSING_PANEL_SELECTOR = '[data-testid="floating-panel-viewport"]';

/** Focus can still be parked on a control inside the closing panel while it animates out. */
const isInClosingPanel = (active: Element): boolean =>
  active instanceof HTMLElement && !!active.closest(CLOSING_PANEL_SELECTOR);

const isFocusLost = (active: Element | null): boolean =>
  !active || active === document.body || isInClosingPanel(active);

const refocusTriggerIfFocusLost = (trigger: TamaguiElement | null): void => {
  if (isFocusLost(document.activeElement) && trigger instanceof HTMLElement) {
    trigger.querySelector('input')?.focus();
  }
};

/** Picker state: committed color, HSV and alpha, adopting the controlled `value` prop. */
const useColorPickerState = ({
  value,
  format,
  showAlpha,
  onValueChange,
}: Pick<ColorPickerControlProps, 'value' | 'format' | 'showAlpha' | 'onValueChange'>) => {
  const parsedInitial = parseColorValue(value, format);
  const initialColor = parsedInitial.hex;
  const [selectedColor, setSelectedColor] = useState<string>(initialColor);
  const [hsv, setHsv] = useState(() => hexToHsv(initialColor || '#000000'));
  const [alpha, setAlpha] = useState(parsedInitial.alpha);

  useEffect(() => {
    const parsed = parseColorValue(value, format);
    if (parsed.hex !== selectedColor) {
      setSelectedColor(parsed.hex);
      if (parsed.hex) {
        setHsv(hexToHsv(parsed.hex));
      }
    }
    if (parsed.alpha !== alpha) {
      setAlpha(parsed.alpha);
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- sync only on prop changes; re-running on local selectedColor/alpha edits would snap lossy (hsl) picks back to the parsed prop
  }, [value, format]);

  const updateFromHsv = useCallback(
    (h: number, s: number, v: number) => {
      const hex = hsvToHex(h, s, v).toUpperCase();
      setHsv({ h, s, v });
      setSelectedColor(hex);
      onValueChange(serializeColorValue(hex, format, alpha, showAlpha));
    },
    [alpha, format, onValueChange, showAlpha],
  );

  const handleChangeHue = useCallback(
    (h: number) => {
      updateFromHsv(h, hsv.s, hsv.v);
    },
    [hsv.s, hsv.v, updateFromHsv],
  );

  const handleChangeSV = useCallback(
    (s: number, v: number) => {
      updateFromHsv(hsv.h, s, v);
    },
    [hsv.h, updateFromHsv],
  );

  const handleHexInput = useCallback(
    (hex: string, nextAlpha?: number) => {
      const normalized = normalizeHex(hex);
      const resolvedAlpha = nextAlpha ?? alpha;
      setHsv(hexToHsv(normalized));
      setSelectedColor(normalized);
      if (nextAlpha !== undefined) {
        setAlpha(nextAlpha);
      }
      onValueChange(serializeColorValue(normalized, format, resolvedAlpha, showAlpha));
    },
    [alpha, format, onValueChange, showAlpha],
  );

  // Selecting a swatch is an edit, not a dismissal.
  // The panel stays open — like the sliders and hex input — and only an
  // outside click / Escape / explicit done closes it.
  const handleSelectPreset = useCallback(
    (color: string) => {
      handleHexInput(normalizeHex(color));
    },
    [handleHexInput],
  );

  const handleClear = useCallback(() => {
    setSelectedColor('');
    setHsv({ h: 0, s: 100, v: 100 });
    setAlpha(100);
    onValueChange('');
  }, [onValueChange]);

  const handleAlphaChange = useCallback(
    (nextAlpha: number) => {
      setAlpha(nextAlpha);
      if (selectedColor) {
        onValueChange(serializeColorValue(selectedColor, format, nextAlpha, showAlpha));
      }
    },
    [format, onValueChange, selectedColor, showAlpha],
  );

  return {
    selectedColor,
    hsv,
    alpha,
    handleChangeHue,
    handleChangeSV,
    handleHexInput,
    handleSelectPreset,
    handleClear,
    handleAlphaChange,
  };
};

const ReadOnlyColorControl = ({
  displayValue,
  placeholder,
  required,
  hasError,
}: Pick<ColorPickerControlProps, 'placeholder' | 'required' | 'hasError'> & { displayValue: string }) => {
  const { knobProps } = useResolvedKnobs();
  const chipPx = CHIP_PX.get(knobProps.size) ?? 18;
  return (
    <InputParts.Box theme={hasError ? 'error' : undefined}>
      <View
        paddingInlineStart="2"
        alignSelf="center">
        <View
          width={chipPx}
          height={chipPx}
          borderRadius={binaryRadius(knobProps.pointy, chipPx)}
          borderWidth={1}
          borderColor="color10"
          backgroundColor={displayValue || 'transparent'}
        />
      </View>
      <InputParts.Area
        value={displayValue}
        readOnly
        placeholder={placeholder}
        aria-readonly="true"
        aria-required={required ?? undefined}
        aria-invalid={hasError || undefined}
      />
    </InputParts.Box>
  );
};

const ColorPickerControl = (props: ColorPickerControlProps) => {
  const {
    value,
    format,
    showAlpha,
    presetColors,
    placeholder,
    disabled,
    readOnly,
    inputProps,
    hasError,
    required,
    id,
    hasLabel,
    a11yLabel,
    helperText,
    onValueChange,
    onBlurControl,
  } = props;
  const [open, setOpen] = useState(false);
  const state = useColorPickerState({ value, format, showAlpha, onValueChange });
  const { selectedColor } = state;
  const popoverRef = useRef<Popover>(null);
  const triggerRef = useRef<TamaguiElement>(null);

  // Return focus to the trigger when the panel closes (Escape / outside click),
  // so keyboard users are not dropped back to the top of the document.
  const restoreTriggerFocus = useCallback(() => {
    if (!isWeb || typeof document === 'undefined') {
      return;
    }
    requestAnimationFrame(() => {
      refocusTriggerIfFocusLost(triggerRef.current);
    });
  }, []);

  if (readOnly) {
    return (
      <ReadOnlyColorControl
        displayValue={value || selectedColor || placeholder}
        placeholder={placeholder}
        required={required}
        hasError={hasError}
      />
    );
  }

  return (
    <ColorPickerPopoverShell
      open={open}
      onOpenChange={(nextOpen) => {
        if (disabled && nextOpen) {
          return;
        }
        setOpen(nextOpen);
        if (!nextOpen) {
          onBlurControl?.();
          restoreTriggerFocus();
        }
      }}
      disabled={disabled}
      popoverRef={popoverRef}
      // "Color, #EF4444": VO gets the field name + current hex on the native
      // trigger (mirrors the DatePicker/Select triggerA11y pattern).
      triggerA11y={{
        label: a11yLabel ?? t('Color'),
        value: value || selectedColor || placeholder,
        hint: helperText,
      }}
      trigger={
        <ColorPickerInputTrigger
          ref={triggerRef}
          value={value || selectedColor}
          placeholder={placeholder}
          disabled={disabled}
          onReset={state.handleClear}
          onButtonPress={() => {
            if (!disabled) {
              setOpen(true);
            }
          }}
          error={hasError}
          id={id}
          // Labeled: the sibling Label wires `aria-labelledby` onto this id
          // itself — naming it here too doubles the spoken name.
          aria-label={hasLabel ? undefined : t('Color')}
          aria-describedby={describedByFor(id, helperText, hasError)}
          aria-required={required ?? undefined}
          aria-invalid={hasError || undefined}
          inputProps={inputProps}
        />
      }>
      <ColorBody
        hue={state.hsv.h}
        saturation={state.hsv.s}
        value={state.hsv.v}
        alpha={state.alpha}
        selectedColor={selectedColor}
        showAlpha={showAlpha}
        presetColors={presetColors}
        onChangeHue={state.handleChangeHue}
        onChangeSV={state.handleChangeSV}
        onChangeAlpha={state.handleAlphaChange}
        onHexInput={state.handleHexInput}
        onSelectPreset={state.handleSelectPreset}
      />
    </ColorPickerPopoverShell>
  );
};

type FieldLayoutProps = ComponentProps<typeof FieldLayout>;
type LayoutKnobProps = NonNullable<FieldLayoutProps['knobProps']>;

interface ColorFieldViewProps {
  layout: Pick<FieldLayoutProps, 'id' | 'label' | 'labelProps' | 'helperText' | 'required' | 'size' | 'disabled'> & {
    knobProps: LayoutKnobProps;
  };
  control: Pick<
    ColorPickerControlProps,
    'format' | 'showAlpha' | 'presetColors' | 'placeholder' | 'disabled' | 'readOnly' | 'inputProps'
  >;
  value: string;
  error: FieldLayoutProps['error'];
  onLayoutBlur: FieldLayoutProps['onBlur'];
  onValueChange: (value: string) => void;
  onBlurControl: () => void;
}

/** Layout + control shared by the standalone and form-bound ColorPicker. */
const ColorFieldView = ({
  layout,
  control,
  value,
  error,
  onLayoutBlur,
  onValueChange,
  onBlurControl,
}: ColorFieldViewProps) => {
  const parsed = parseColorValue(value, control.format);
  const formatError = value.trim() && !parsed.isValid ? unrecognizedColorError(control.format) : undefined;
  const { label } = layout;
  return (
    <FieldLayout
      {...layout}
      error={error ?? formatError}
      onBlur={onLayoutBlur}>
      <InputParts size={layout.size ?? layout.knobProps.sizeToken}>
        <ColorPickerControl
          {...control}
          value={value}
          hasError={Boolean(error) || formatError !== undefined}
          required={layout.required}
          id={layout.id}
          hasLabel={Boolean(label)}
          // oxlint-disable-next-line anti-slop/no-runtime-typeof -- label is a ReactNode; only a plain string can serve as the native announcement
          a11yLabel={typeof label === 'string' ? label : undefined}
          helperText={layout.helperText}
          onValueChange={onValueChange}
          onBlurControl={onBlurControl}
        />
      </InputParts>
    </FieldLayout>
  );
};

// ---------------------------------------------------------------------------
// ColorPicker — main exported component
// ---------------------------------------------------------------------------

export const ColorPicker = <
  TParentData,
  TName extends DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>> | undefined = undefined,
  TFormValidator extends Validator<TParentData> | undefined = undefined,
  TData extends DeepValue<TParentData, TName> = DeepValue<TParentData, TName>,
>(
  props: ColorPickerProps<TParentData, TName, TFieldValidator, TFormValidator, TData>,
) => {
  const {
    defaultValue,
    form,
    format: _format = 'hex',
    showAlpha = false,
    presetColors: presetColorsProp,
    placeholder = t('Select color'),
    inputProps,
    mode,
    name,
    preserveValue,
    validators,
    disabled,
    readOnly,
    label,
    labelProps,
    error: errorProp,
    helperText,
    required,
    size,
    onBlur,
    value: controlledValue,
    onChange,
    // oxlint-disable-next-line typescript/no-deprecated -- the deprecated alias is still honored for back-compat
    onValueChange,
    skeleton,
    compact,
    id: idProp,
  } = props;

  const themePresets = useThemePresetColors();
  const presetColors = presetColorsProp ?? themePresets;

  const { resolvedForm, knobProps, id } = useFormField({ form, id: idProp, compact });
  const resolvedValidators = useResolvedValidators(required, validators, label, name);
  // SAFETY: a ColorPicker field stores its serialized color string, or nothing before a pick
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the SAFETY note above
  const seed = controlledValue ?? (defaultValue as string | undefined);
  // Canonical `onChange` and the alias `onValueChange` both fire from a
  // single emit per change (same reconciliation as Switch).
  const { standaloneValue, handleStandaloneChange, emitValueChange } = useStandaloneValue({
    controlledValue,
    initial: seed ?? '',
    onChange,
    onValueChange,
  });

  // Render skeleton placeholder
  if (skeleton) {
    // Mirror the live anatomy: the control is a shrink-wrapped
    // sizeToken square (not a stretch-width bar), so the label MUST be a
    // deterministic px width — never % — or it resolves against a width
    // computed without the % child and overflows. Radius matches the live
    // ColorPickerInputTrigger / swatch (`knobProps.borderRadius`).
    const cellSize = size ?? knobProps.sizeToken;
    return (
      <InputParts size={cellSize}>
        {Boolean(label) && (
          <Skeleton
            variant="text"
            width={96}
            height={14}
          />
        )}
        <Skeleton
          variant="rounded"
          width={cellSize}
          height={cellSize}
          borderRadius={knobProps.borderRadius.borderRadius}
        />
      </InputParts>
    );
  }

  const layout = { id, label, labelProps, helperText, required, size, knobProps, disabled };
  const control = { format: _format, showAlpha, presetColors, placeholder, disabled, readOnly, inputProps };

  if (!resolvedForm || name === undefined || name === '') {
    return (
      <ColorFieldView
        layout={layout}
        control={control}
        value={controlledValue ?? standaloneValue}
        error={errorProp}
        onLayoutBlur={onBlur}
        onValueChange={handleStandaloneChange}
        onBlurControl={() => {
          // SAFETY: a panel close has no DOM FocusEvent; FieldLayout blur handlers never read the event
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the SAFETY note above
          onBlur?.(undefined as never);
        }}
      />
    );
  }

  return (
    <Field
      defaultValue={defaultValue}
      form={resolvedForm}
      mode={mode}
      name={name}
      preserveValue={preserveValue}
      validators={resolvedValidators}>
      {(field) => (
        <ColorFieldView
          layout={layout}
          control={control}
          // SAFETY: a ColorPicker field stores its serialized color string, or nothing before a pick
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the SAFETY note above
          value={(field.state.value as string | undefined) ?? ''}
          error={getFieldError(field, errorProp)}
          onLayoutBlur={mergeFieldHandler(field, 'handleBlur', onBlur)}
          onValueChange={(newValue) => {
            // SAFETY: the picker only emits serialized color strings, which is this field's value type
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TData is a deferred generic; the picker only emits strings
            field.handleChange(newValue as TData);
            // Form mode also notifies user callbacks (family norm).
            emitValueChange(newValue);
          }}
          onBlurControl={mergeFieldHandler(field, 'handleBlur', onBlur)}
        />
      )}
    </Field>
  );
};
