import { formatAbsoluteDateTime } from '@repo/theme';
import type { DeepKeys, DeepValue } from '@tanstack/form-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import { Text, View, isWeb } from 'tamagui';

import { FloatingPanel } from '../../FloatingPanel';
import type { TanstackFieldProps } from '../../form-field-props';
import { Input as InputParts } from '../../InputParts';
import { t } from '../../shared/t';
import { TimeWheels } from '../../shared/TimeColumn';
import { useBoundField } from '../../shared/use-bound-field';
import type { Validator } from '../../types';

import { DatePickerFieldValueSync, useControlledDate } from './FieldValueSync';
import { MonthPanel, SingleDayGrid } from './month-panel';
import {
  CalendarPanelFrame,
  DatePickerClearButton,
  DatePickerInputTrigger,
  useCalendarKnobs,
  useDateNavigation,
} from './parts';
import { PickerFieldShell } from './PickerFieldShell';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type TimeFormat = '12h' | '24h';

export type DatetimePickerProps<
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- default mirrors FormFieldProps/FieldComponentProps; untyped forms have no owner shape
  TParentData = Record<string, unknown>,
  TName extends DeepKeys<TParentData> = DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>> = undefined,
  TFormValidator extends Validator<TParentData> = undefined,
  TData extends DeepValue<TParentData, TName> = DeepValue<TParentData, TName>,
> = TanstackFieldProps<TParentData, TName, TFieldValidator, TFormValidator, TData> & {
  placeholder?: string;
  minDate?: Date;
  maxDate?: Date;
  disabled?: boolean;
  timeFormat?: TimeFormat;
  minuteStep?: number;
  showSeconds?: boolean;
  inputProps?: Omit<ComponentProps<typeof InputParts.Area>, 'value' | 'onChangeText' | 'ref'>;
  /** When true, renders a skeleton placeholder instead of the datetime picker */
  skeleton?: boolean;
  /** When true, applies compact density (tighter layout gaps; control size unchanged) */
  compact?: boolean;
  /** Standalone controlled value (Date or ISO string). Ignored when used inside a form. */
  value?: Date | string | null;
  /**
   * Canonical change handler, consistent with the rest of the field family.
   * Prefer this over `onValueChange`.
   */
  onChange?: (value: Date | null) => void;
  /** @deprecated Use `onChange` instead. */
  onValueChange?: (value: Date | null) => void;
  /** Native only. `false` keeps the catalog overlay; omit for the OS picker. */
  native?: boolean;
};

// ---------------------------------------------------------------------------
// Time utilities
// ---------------------------------------------------------------------------

const parseTimeFromDate = (date: Date) => ({
  h: date.getHours(),
  m: date.getMinutes(),
  s: date.getSeconds(),
});

/**
 * Timestamp register: one register formats the whole value, date part
 * and time part together. Composing `formatAbsoluteDate` with a hand-built
 * clock is what let this half drift from the native half by the separator
 * Intl puts between the two ("Mar 5, 2026 2:30 PM" vs "Mar 5, 2026, 2:30 PM");
 * the picker's `timeFormat` / `showSeconds` contract now rides the register.
 */
const formatDatetimeDisplay = (date: Date | null, timeFormat: TimeFormat, showSeconds: boolean): string => {
  if (!date) {
    return '';
  }
  return formatAbsoluteDateTime(date, {
    year: 'always',
    hour12: timeFormat === '12h',
    seconds: showSeconds,
  });
};

// ---------------------------------------------------------------------------
// TimeSection — time selection within the picker
// ---------------------------------------------------------------------------

interface TimeSectionProps {
  selectedDate: Date;
  onTimeChange: (date: Date) => void;
  timeFormat: TimeFormat;
  minuteStep: number;
  showSeconds: boolean;
}

const TimeSection = ({ selectedDate, onTimeChange, timeFormat, minuteStep, showSeconds }: TimeSectionProps) => {
  const { h, m, s } = parseTimeFromDate(selectedDate);

  const handleChange = useCallback(
    (hour24: number, minute: number, second: number) => {
      const next = new Date(selectedDate);
      next.setHours(hour24, minute, second);
      onTimeChange(next);
    },
    [onTimeChange, selectedDate],
  );

  return (
    <TimeWheels
      hour24={h}
      minute={m}
      second={s}
      timeFormat={timeFormat}
      minuteStep={minuteStep}
      showSeconds={showSeconds}
      onChange={handleChange}
    />
  );
};

// ---------------------------------------------------------------------------
// DatetimePickerBody — combined date and time selection
// ---------------------------------------------------------------------------

type ViewMode = 'date' | 'time';

interface DatetimePickerBodyProps {
  displayDate: Date;
  selectedDatetime: Date | null;
  onSelectDatetime: (date: Date) => void;
  onNavigateMonth: (direction: 'prev' | 'next') => void;
  onSetDisplayDate: (date: Date) => void;
  minDate?: Date;
  maxDate?: Date;
  timeFormat: TimeFormat;
  minuteStep: number;
  showSeconds: boolean;
}

const DatetimePickerBody = ({
  displayDate,
  selectedDatetime,
  onSelectDatetime,
  onNavigateMonth,
  onSetDisplayDate,
  minDate,
  maxDate,
  timeFormat,
  minuteStep,
  showSeconds,
}: DatetimePickerBodyProps) => {
  const { knobProps } = useCalendarKnobs();
  const { px } = knobProps.nestedControl;
  const [activeTab, setActiveTab] = useState<ViewMode>('date');

  const handleDateSelect = useCallback(
    (date: Date) => {
      // Preserve time from selected datetime if exists
      if (selectedDatetime) {
        date.setHours(selectedDatetime.getHours(), selectedDatetime.getMinutes(), selectedDatetime.getSeconds());
      }
      onSelectDatetime(date);
      setActiveTab('time');
    },
    [selectedDatetime, onSelectDatetime],
  );

  const handleTimeChange = useCallback(
    (date: Date) => {
      onSelectDatetime(date);
    },
    [onSelectDatetime],
  );

  return (
    <View
      flexDirection="column"
      alignItems="center"
      minWidth={px * 7}
      alignSelf="stretch">
      <View
        flexDirection="row"
        width="100%"
        {...knobProps.panelPadding}
        // The active content frame owns the space below this strip.
        paddingBottom={0}>
        {(['date', 'time'] as const).map((tab) => {
          const active = activeTab === tab;
          const tabDisabled = tab === 'time' && !selectedDatetime;
          return (
            <View
              key={tab}
              flex={1}
              height={px}
              alignItems="center"
              justifyContent="center"
              cursor={tabDisabled ? 'default' : 'pointer'}
              opacity={tabDisabled ? 0.5 : 1}
              theme={active ? 'accent' : undefined}
              backgroundColor={active ? '$background' : 'transparent'}
              onPress={() => {
                if (!tabDisabled) {
                  setActiveTab(tab);
                }
              }}
              data-nested-px={px}>
              <Text
                {...knobProps.label}
                {...knobProps.textWeight}
                fontWeight={active ? '600' : '400'}>
                {tab === 'date' ? t('Date') : t('Time')}
              </Text>
            </View>
          );
        })}
      </View>

      {activeTab === 'date' ? (
        <MonthPanel
          displayDate={displayDate}
          onSetDisplayDate={onSetDisplayDate}
          onPrevMonth={() => {
            onNavigateMonth('prev');
          }}
          onNextMonth={() => {
            onNavigateMonth('next');
          }}>
          {(calendarData) => (
            <SingleDayGrid
              calendarData={calendarData}
              selectedDate={selectedDatetime}
              onSelectDate={handleDateSelect}
              minDate={minDate}
              maxDate={maxDate}
            />
          )}
        </MonthPanel>
      ) : (
        selectedDatetime && (
          <CalendarPanelFrame>
            <View width={px * 7}>
              <TimeSection
                selectedDate={selectedDatetime}
                onTimeChange={handleTimeChange}
                timeFormat={timeFormat}
                minuteStep={minuteStep}
                showSeconds={showSeconds}
              />
            </View>
          </CalendarPanelFrame>
        )
      )}
    </View>
  );
};

// ---------------------------------------------------------------------------
// DatetimePicker — main exported component
// ---------------------------------------------------------------------------

export const DatetimePicker = <
  TParentData,
  TName extends DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>> = undefined,
  TFormValidator extends Validator<TParentData> = undefined,
  TData extends DeepValue<TParentData, TName> = DeepValue<TParentData, TName>,
>(
  props: DatetimePickerProps<TParentData, TName, TFieldValidator, TFormValidator, TData>,
) => {
  const bound = useBoundField(props);
  const {
    defaultValue,
    value: controlledValue,
    onChange,
    // oxlint-disable-next-line typescript/no-deprecated -- the deprecated alias is still honored until removed
    onValueChange,
    placeholder = t('Select date and time'),
    minDate,
    maxDate,
    disabled,
    label,
    required,
    size,
    readOnly,
    timeFormat = '12h',
    minuteStep = 5,
    showSeconds = false,
    knobProps,
    id,
  } = bound;
  const hasLabel = Boolean(label);

  const [open, setOpen] = useState(false);
  const [selectedDatetime, setSelectedDatetime] = useControlledDate(controlledValue, defaultValue);
  // Axiom 11 VALUE IS DATA: the calendar opens at the selected value's
  // month, not today's — seed from the current value and re-seed per open.
  const { displayDate, setDisplayDate, navigateMonth } = useDateNavigation(selectedDatetime ?? undefined);
  const selectedDatetimeRef = useRef(selectedDatetime);
  useEffect(() => {
    selectedDatetimeRef.current = selectedDatetime;
  }, [selectedDatetime]);

  const openPicker = useCallback(() => {
    const seed = selectedDatetimeRef.current;
    if (seed != null) {
      setDisplayDate(seed);
    }
    setOpen(true);
  }, [setDisplayDate]);

  const handleDatetimeSelect = useCallback(
    (date: Date, fieldChange?: (value: Date | null) => void) => {
      if (minDate && date < minDate) {
        return;
      }
      if (maxDate && date > maxDate) {
        return;
      }
      setSelectedDatetime(date);
      setDisplayDate(date);
      fieldChange?.(date);
      // Canonical `onChange` and the alias `onValueChange` both fire (single emit).
      onChange?.(date);
      onValueChange?.(date);
    },
    [minDate, maxDate, setSelectedDatetime, setDisplayDate, onChange, onValueChange],
  );

  const handleClearDatetime = useCallback(
    (fieldChange?: (value: Date | null) => void) => {
      setSelectedDatetime(null);
      setDisplayDate(new Date());
      fieldChange?.(null);
      onChange?.(null);
      onValueChange?.(null);
    },
    [setSelectedDatetime, setDisplayDate, onChange, onValueChange],
  );

  const displayValue = useMemo(
    () => formatDatetimeDisplay(selectedDatetime, timeFormat, showSeconds),
    [selectedDatetime, timeFormat, showSeconds],
  );

  const pickerContent = (fieldChange?: (value: Date | null) => void) => (
    <DatetimePickerBody
      displayDate={displayDate}
      selectedDatetime={selectedDatetime}
      onSelectDatetime={(date) => {
        handleDatetimeSelect(date, fieldChange);
      }}
      onNavigateMonth={navigateMonth}
      onSetDisplayDate={setDisplayDate}
      minDate={minDate}
      maxDate={maxDate}
      timeFormat={timeFormat}
      minuteStep={minuteStep}
      showSeconds={showSeconds}
    />
  );

  const renderTrigger = (value: string, hasError = false, fieldChange?: (value: Date | null) => void) => (
    <DatePickerInputTrigger
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      open={open}
      onReset={() => {
        handleClearDatetime(fieldChange);
      }}
      onButtonPress={openPicker}
      error={hasError}
      id={id}
      aria-label={hasLabel ? undefined : t('Date and time')}
      aria-required={required === true || undefined}
      aria-invalid={hasError || undefined}
    />
  );

  const renderPopover = (hasError = false, blurHandler?: () => void, fieldChange?: (value: Date | null) => void) => {
    if (readOnly) {
      return (
        <InputParts.Box>
          <InputParts.Area
            value={displayValue}
            readOnly
            id={id}
            aria-label={hasLabel ? undefined : t('Date and time')}
            aria-readonly="true"
            aria-required={required === true || undefined}
            aria-invalid={hasError || undefined}
            placeholder={placeholder}
          />
        </InputParts.Box>
      );
    }
    const handleOpenChange = (isOpen: boolean) => {
      // Re-seed the visible month from the current value on every open.
      if (isOpen && selectedDatetimeRef.current) {
        setDisplayDate(selectedDatetimeRef.current);
      }
      setOpen(isOpen);
      if (!isOpen) {
        blurHandler?.();
      }
    };
    return (
      <FloatingPanel
        open={open}
        onOpenChange={handleOpenChange}
        trigger={renderTrigger(displayValue, hasError, fieldChange)}
        triggerEnd={
          !isWeb && displayValue !== '' ? (
            <DatePickerClearButton
              onReset={() => {
                handleClearDatetime(fieldChange);
              }}
              disabled={disabled}
            />
          ) : undefined
        }
        disabled={disabled}
        sizing="grow"
        contentPadding="none"
        widthMode="fit-content">
        {pickerContent(fieldChange)}
      </FloatingPanel>
    );
  };

  return (
    <PickerFieldShell<Date | null>
      bound={bound}
      inputSize={size ?? knobProps.sizeToken}
      renderSync={(value) => (
        <DatePickerFieldValueSync
          value={value}
          onSync={setSelectedDatetime}
        />
      )}
      renderControl={renderPopover}
    />
  );
};
