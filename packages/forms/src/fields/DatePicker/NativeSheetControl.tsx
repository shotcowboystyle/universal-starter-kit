import { useCallback, useState } from 'react';
import { Pressable as RNPressable } from 'react-native';
import type { SizeTokens } from 'tamagui';

import { Input as InputParts } from '../../InputParts';
import { useBoundField } from '../../shared/use-bound-field';
import type { BoundFieldInput } from '../../shared/use-bound-field';
import { OsDateTimeSheet } from '../nativeDateTime/OsDateTimeSheet';
import type { OsDateTimeMode } from '../nativeDateTime/OsDateTimeSheet';

import { DatePickerFieldValueSync, useControlledDate } from './FieldValueSync';
import { DatePickerInputTrigger } from './parts';
import { PickerFieldShell } from './PickerFieldShell';

interface NativeSheetControlProps {
  mode: Extract<OsDateTimeMode, 'date' | 'datetime'>;
  /** Accessible name used when the field has no visible label. */
  a11yLabel: string;
  hasLabel: boolean;
  display: string;
  placeholder: string;
  id: string;
  selected: Date | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  readOnly?: boolean;
  disabled?: boolean;
  required?: boolean;
  hasError: boolean;
  minDate?: Date;
  maxDate?: Date;
  onClear: () => void;
  onConfirm: (date: Date) => void;
  onBlur?: () => void;
}

const ReadOnlySheetValue = ({
  display,
  placeholder,
  required,
  hasError,
}: Pick<NativeSheetControlProps, 'display' | 'placeholder' | 'required' | 'hasError'>) => (
  <InputParts.Box>
    <InputParts.Area
      value={display}
      readOnly
      aria-readonly="true"
      aria-required={required === true || undefined}
      aria-invalid={hasError || undefined}
      placeholder={placeholder}
    />
  </InputParts.Box>
);

type SheetTriggerProps = Pick<
  NativeSheetControlProps,
  'a11yLabel' | 'hasLabel' | 'display' | 'placeholder' | 'id' | 'open' | 'disabled' | 'required' | 'hasError'
> & { onOpen: () => void; onClear: () => void };

/** Pressable trigger that opens the OS sheet. */
const SheetTrigger = ({
  a11yLabel,
  hasLabel,
  display,
  placeholder,
  id,
  open,
  disabled,
  required,
  hasError,
  onOpen,
  onClear,
}: SheetTriggerProps) => (
  <RNPressable
    onPress={() => {
      if (!disabled) {
        onOpen();
      }
    }}
    disabled={disabled}
    accessibilityRole="button"
    accessibilityLabel={hasLabel ? undefined : a11yLabel}
    accessibilityValue={{ text: display === '' ? placeholder : display }}
    style={{ width: '100%' }}>
    <DatePickerInputTrigger
      value={display}
      placeholder={placeholder}
      disabled={disabled}
      open={open}
      onReset={onClear}
      onButtonPress={() => {
        // The wrapping Pressable opens the sheet.
      }}
      error={hasError}
      id={id}
      aria-label={hasLabel ? undefined : a11yLabel}
      aria-required={required === true || undefined}
      aria-invalid={hasError || undefined}
    />
  </RNPressable>
);

/** Native picker control: a pressable trigger that opens the OS date/time sheet. */
const NativeSheetControl = (props: NativeSheetControlProps) => {
  const {
    mode,
    a11yLabel,
    hasLabel,
    display,
    placeholder,
    id,
    selected,
    open,
    onOpenChange,
    readOnly,
    disabled,
    required,
    hasError,
    minDate,
    maxDate,
    onClear,
    onConfirm,
    onBlur,
  } = props;
  if (readOnly) {
    return (
      <ReadOnlySheetValue
        display={display}
        placeholder={placeholder}
        required={required}
        hasError={hasError}
      />
    );
  }
  return (
    <>
      <SheetTrigger
        a11yLabel={a11yLabel}
        hasLabel={hasLabel}
        display={display}
        placeholder={placeholder}
        id={id}
        open={open}
        disabled={disabled}
        required={required}
        hasError={hasError}
        onOpen={() => {
          onOpenChange(true);
        }}
        onClear={onClear}
      />
      <OsDateTimeSheet
        open={open}
        // oxlint-disable-next-line react/purity -- the sheet opens on the current time when nothing is selected yet
        value={selected ?? new Date()}
        mode={mode}
        minDate={minDate}
        maxDate={maxDate}
        onCancel={() => {
          onOpenChange(false);
          onBlur?.();
        }}
        onConfirm={(date) => {
          onConfirm(date);
          onBlur?.();
        }}
      />
    </>
  );
};

interface NativeSheetPickerInput extends BoundFieldInput {
  placeholder?: string;
  minDate?: Date;
  maxDate?: Date;
  readOnly?: boolean;
  disabled?: boolean;
  size?: SizeTokens;
  value?: Date | string | null;
  defaultValue?: unknown;
  onChange?: (value: Date | null) => void;
  /** @deprecated Use `onChange` instead. */
  onValueChange?: (value: Date | null) => void;
}

interface NativeSheetPickerProps<P extends NativeSheetPickerInput> {
  props: P;
  mode: NativeSheetControlProps['mode'];
  /** Accessible name used when the field has no visible label. */
  a11yLabel: string;
  defaultPlaceholder: string;
  formatDisplay: (date: Date | null) => string;
}

/** The native date/datetime picker: OS sheet control inside the shared field chrome. */
export const NativeSheetPicker = <P extends NativeSheetPickerInput>({
  props,
  mode,
  a11yLabel,
  defaultPlaceholder,
  formatDisplay,
}: NativeSheetPickerProps<P>) => {
  const bound = useBoundField(props);
  const {
    defaultValue,
    value: controlledValue,
    onChange,
    // oxlint-disable-next-line typescript/no-deprecated -- the deprecated alias is still honored until removed
    onValueChange,
    placeholder = defaultPlaceholder,
    minDate,
    maxDate,
    disabled,
    label,
    required,
    size,
    readOnly,
    knobProps,
    id,
  } = bound;
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useControlledDate(controlledValue, defaultValue);

  const commit = useCallback(
    (date: Date | null, fieldChange?: (value: Date | null) => void) => {
      setSelected(date);
      fieldChange?.(date);
      onChange?.(date);
      onValueChange?.(date);
      setOpen(false);
    },
    [setSelected, onChange, onValueChange],
  );

  const renderControl = (hasError = false, blurHandler?: () => void, fieldChange?: (value: Date | null) => void) => (
    <NativeSheetControl
      mode={mode}
      a11yLabel={a11yLabel}
      hasLabel={Boolean(label)}
      display={formatDisplay(selected)}
      placeholder={placeholder}
      id={id}
      selected={selected}
      open={open}
      onOpenChange={setOpen}
      readOnly={readOnly}
      disabled={disabled}
      required={required}
      hasError={hasError}
      minDate={minDate}
      maxDate={maxDate}
      onClear={() => {
        commit(null, fieldChange);
      }}
      onConfirm={(date) => {
        commit(date, fieldChange);
      }}
      onBlur={blurHandler}
    />
  );

  return (
    <PickerFieldShell<Date | null>
      bound={bound}
      layoutOnBlur
      inputSize={size ?? knobProps.sizeToken}
      renderSync={(value) => (
        <DatePickerFieldValueSync
          value={value}
          onSync={setSelected}
        />
      )}
      renderControl={renderControl}
    />
  );
};
