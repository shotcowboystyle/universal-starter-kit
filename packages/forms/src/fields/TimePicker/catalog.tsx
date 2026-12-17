import type { ComponentProps, ReactNode } from 'react';
import { useCallback, useMemo } from 'react';
import { isWeb } from 'tamagui';

import type { StringFieldProps } from '../../BoundFieldLayout';
import { Field, FieldLayout } from '../../FieldLayout';
import { FloatingPanel } from '../../FloatingPanel';
import { Input as InputParts } from '../../InputParts';
import { t } from '../../shared/t';
import { getFieldError, mergeFieldHandler } from '../../shared/utils';
import { Skeleton } from '../../Skeleton';

import {
  TimePanel,
  TimePickerClearButton,
  TimePickerInputTrigger,
  firstError,
  formatTimeDisplay,
  isValidTimeString,
} from './parts';
import type { TimeFormat } from './parts';
import { useTimeFieldState } from './use-time-field-state';

export type { TimeFormat } from './parts';
export { formatTimeDisplay, isValidTimeString, parseTimeString, toTimeString } from './parts';

export interface TimePickerProps extends StringFieldProps {
  /** Time string in "HH:MM" or "HH:MM:SS" 24h format */
  value?: string;
  /** Display format (default "12h") */
  timeFormat?: TimeFormat;
  /** Minute step increment (default 5) */
  minuteStep?: number;
  /** Show seconds column (default false) */
  showSeconds?: boolean;
  placeholder?: string;
  clockIcon?: ReactNode;
  /** When true, renders a skeleton placeholder instead of the time picker */
  skeleton?: boolean;
  /** When true, applies compact density (tighter layout gaps; control size unchanged) */
  compact?: boolean;
  /** Native only. Omit for the OS time wheel; `false` keeps the catalog panel. */
  native?: boolean;
}

type FieldChange = (value: string) => void;

const triggerLabel = (label: ReactNode): string => {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- label is a ReactNode; only a non-empty string can name the trigger for assistive tech
  const text = typeof label === 'string' && label !== '' ? label : undefined;
  return text ?? t('Time');
};

interface TimeShared {
  id: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  readOnly?: boolean;
  disabled?: boolean;
  required?: boolean;
  label: ReactNode;
  hasLabel: boolean;
  helperText?: string;
  placeholder: string;
  clockIcon?: ReactNode;
  timeFormat: TimeFormat;
  minuteStep: number;
  showSeconds: boolean;
  onTimeChange: (time: string, fieldChange?: FieldChange) => void;
}

interface TimeFieldControlProps {
  shared: TimeShared;
  triggerValue: string;
  hasError: boolean;
  /** Current time string shown in the panel. */
  panelValue: string;
  blurHandler?: () => void;
  fieldChange?: FieldChange;
}

/** Closing the panel counts as a blur. */
const openChangeHandler = (setOpen: (open: boolean) => void, blurHandler?: () => void) => (isOpen: boolean) => {
  setOpen(isOpen);
  if (!isOpen) {
    blurHandler?.();
  }
};

const TimeFieldControl = ({
  shared,
  triggerValue,
  hasError,
  panelValue,
  blurHandler,
  fieldChange,
}: TimeFieldControlProps) => {
  const { id, open, setOpen, readOnly, disabled, required, label, hasLabel, helperText, placeholder, clockIcon } =
    shared;
  const renderTrigger = (readonly = false) => (
    <TimePickerInputTrigger
      value={triggerValue}
      placeholder={placeholder}
      disabled={disabled}
      error={hasError}
      id={id}
      clockIcon={clockIcon}
      onOpen={() => {
        setOpen(true);
      }}
      onClear={() => {
        shared.onTimeChange('', fieldChange);
      }}
      aria-label={hasLabel ? undefined : t('Time')}
      aria-readonly={readonly || undefined}
      aria-required={required === true || undefined}
      aria-invalid={hasError || undefined}
    />
  );
  if (readOnly) {
    return renderTrigger(true);
  }
  return (
    <FloatingPanel
      open={open}
      onOpenChange={openChangeHandler(setOpen, blurHandler)}
      disabled={disabled}
      sizing="grow"
      widthMode="at-least-trigger"
      contentPadding="none"
      triggerA11y={{
        label: triggerLabel(label),
        value: triggerValue === '' ? placeholder : triggerValue,
        hint: helperText,
      }}
      trigger={renderTrigger()}
      triggerEnd={
        !isWeb && triggerValue !== '' ? (
          <TimePickerClearButton
            onClear={() => {
              shared.onTimeChange('', fieldChange);
            }}
            disabled={disabled}
          />
        ) : undefined
      }>
      <TimePanel
        value={panelValue === '' ? '00:00' : panelValue}
        onChange={(time) => {
          shared.onTimeChange(time, fieldChange);
        }}
        timeFormat={shared.timeFormat}
        minuteStep={shared.minuteStep}
        showSeconds={shared.showSeconds}
      />
    </FloatingPanel>
  );
};

const TimeSkeleton = ({
  id,
  size,
  knobProps,
}: Pick<ComponentProps<typeof FieldLayout>, 'id' | 'size'> & {
  knobProps: NonNullable<ComponentProps<typeof FieldLayout>['knobProps']>;
}) => (
  <FieldLayout
    id={id}
    size={size}
    knobProps={knobProps}>
    <Skeleton
      variant="rounded"
      width="100%"
      height={knobProps.sizeToken}
    />
  </FieldLayout>
);

/** Display string + validity of a bound field's raw time value. */
const describeFieldTime = (fieldValue: string, timeFormat: TimeFormat, showSeconds: boolean) => {
  const invalid = !!fieldValue.trim() && !isValidTimeString(fieldValue);
  return {
    invalid,
    formatError: invalid ? t('Invalid time value') : undefined,
    display: invalid ? '' : formatTimeDisplay(fieldValue, timeFormat, showSeconds),
  };
};

export const TimePicker = (props: TimePickerProps) => {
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
    value: valueProp,
    defaultValue,
    onChange,
    onBlur,
    disabled,
    readOnly,
    timeFormat = '12h',
    minuteStep = 5,
    showSeconds = false,
    placeholder = t('Select time'),
    clockIcon,
    skeleton,
    compact,
  } = props;
  const {
    resolvedForm,
    knobProps,
    id,
    hasLabel,
    resolvedValidators,
    open,
    setOpen,
    value,
    setValue: setInternalValue,
    valueIsInvalid,
    formatError,
  } = useTimeFieldState({
    form: formProp,
    id: idProp,
    compact,
    label,
    required,
    validators,
    name,
    value: valueProp,
    defaultValue,
  });

  const displayValue = useMemo(
    () => (valueIsInvalid ? '' : formatTimeDisplay(value, timeFormat, showSeconds)),
    [value, valueIsInvalid, timeFormat, showSeconds],
  );

  const handleChange = useCallback(
    (time: string, fieldChange?: FieldChange) => {
      setInternalValue(time);
      fieldChange?.(time);
      onChange?.(time);
    },
    [onChange, setInternalValue],
  );

  if (skeleton) {
    return (
      <TimeSkeleton
        id={id}
        size={size}
        knobProps={knobProps}
      />
    );
  }

  const shared: TimeShared = {
    id,
    open,
    setOpen,
    readOnly,
    disabled,
    required,
    label,
    hasLabel,
    helperText,
    placeholder,
    clockIcon,
    timeFormat,
    minuteStep,
    showSeconds,
    onTimeChange: handleChange,
  };

  if (!resolvedForm || name === undefined || name === '') {
    return (
      <FieldLayout
        id={id}
        label={label}
        labelProps={labelProps}
        error={firstError(error, formatError)}
        helperText={helperText}
        required={required}
        size={size}
        knobProps={knobProps}
        onBlur={onBlur}
        disabled={disabled}>
        <InputParts size={size ?? knobProps.sizeToken}>
          <TimeFieldControl
            shared={shared}
            triggerValue={displayValue}
            hasError={Boolean(error) || valueIsInvalid}
            panelValue={value}
            blurHandler={onBlur}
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
        const fieldValue = field.state.value ?? '';
        const fieldTime = describeFieldTime(fieldValue, timeFormat, showSeconds);
        return (
          <FieldLayout
            id={id}
            label={label}
            labelProps={labelProps}
            error={firstError(resolvedError, fieldTime.formatError)}
            helperText={helperText}
            required={required}
            size={size}
            knobProps={knobProps}
            onBlur={mergeFieldHandler(field, 'handleBlur', onBlur)}
            disabled={disabled}>
            <InputParts size={size ?? knobProps.sizeToken}>
              <TimeFieldControl
                shared={shared}
                triggerValue={fieldTime.display}
                hasError={Boolean(resolvedError) || fieldTime.invalid}
                panelValue={fieldValue}
                blurHandler={mergeFieldHandler(field, 'handleBlur', onBlur)}
                fieldChange={(v) => {
                  field.handleChange(v);
                }}
              />
            </InputParts>
          </FieldLayout>
        );
      }}
    </Field>
  );
};
