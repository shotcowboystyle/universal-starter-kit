import { useGlyphColor } from '@repo/theme';
import type { DeepKeys, DeepValue } from '@tanstack/form-core';
import { useCallback, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import { Text, View } from 'tamagui';
import type { Popover } from 'tamagui';

import type { TanstackFieldProps } from '../../form-field-props';
// oxlint-disable-next-line react-doctor/no-barrel-import -- generated index of the few icons this package uses (tamagui CLI); pickers' tests mock it as one module
import { ChevronLeft, ChevronRight } from '../../icons/lucide';
import { Input as InputParts } from '../../InputParts';
import { t } from '../../shared/t';
import { useBoundField } from '../../shared/use-bound-field';
import type { Validator } from '../../types';

import { FieldValueSync } from './FieldValueSync';
import {
  CalendarChromeButton,
  CalendarPanelFrame,
  CalendarTextButton,
  DatePickerInputTrigger,
  DatePickerPopoverShell,
  MonthGrid,
  YearGrid,
  months,
  useCalendarKnobs,
  useDateAnimation,
  useDateNavigation,
  yearPageSize,
} from './parts';
import { PickerFieldShell } from './PickerFieldShell';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface MonthPickerValue {
  year: number;
  month: number;
}

export type MonthPickerProps<
  TParentData = object,
  TName extends DeepKeys<TParentData> = DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>> = undefined,
  TFormValidator extends Validator<TParentData> = undefined,
  TData extends DeepValue<TParentData, TName> = DeepValue<TParentData, TName>,
> = TanstackFieldProps<TParentData, TName, TFieldValidator, TFormValidator, TData> & {
  /** When true, render a non-interactive skeleton instead of the picker. */
  skeleton?: boolean;
  /** When true, applies compact density (tighter layout gaps; control size unchanged) */
  compact?: boolean;
  placeholder?: string;
  disabled?: boolean;
  minYear?: number;
  maxYear?: number;
  inputProps?: Omit<ComponentProps<typeof InputParts.Area>, 'value' | 'onChangeText' | 'ref'>;
  /**
   * Canonical change handler, consistent with the rest of the field family.
   * Fires with the selected month or `null` when cleared.
   */
  onChange?: (value: MonthPickerValue | null) => void;
};

// ---------------------------------------------------------------------------
// formatMonthDisplay — format month/year for display
// ---------------------------------------------------------------------------

type FieldChange = (value: MonthPickerValue | null) => void;

const isNumber = (value: unknown): value is number => typeof value === 'number';

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- boundary parser: field state arrives untyped from TanStack
const parseMonthPickerValue = (raw: unknown): MonthPickerValue | null => {
  if (!(raw instanceof Object) || !('month' in raw) || !('year' in raw)) {
    return null;
  }
  return isNumber(raw.month) && isNumber(raw.year) ? { month: raw.month, year: raw.year } : null;
};

const sameMonthValue = (prev: MonthPickerValue | null, next: MonthPickerValue | null): MonthPickerValue | null => {
  if (prev === next) {
    return prev;
  }
  if (prev === null || next === null) {
    return next;
  }
  return prev.month === next.month && prev.year === next.year ? prev : next;
};

const formatMonthDisplay = (value: MonthPickerValue | null): string => {
  if (!value) {
    return '';
  }
  return `${months[value.month]} ${value.year}`;
};

// ---------------------------------------------------------------------------
// MonthPickerBody — month and year selection
// ---------------------------------------------------------------------------

type ViewMode = 'month' | 'year';

interface MonthPickerBodyProps {
  displayDate: Date;
  selectedValue: MonthPickerValue | null;
  onSelectMonth: (value: MonthPickerValue) => void;
  onSetDisplayDate: (date: Date) => void;
  minYear?: number;
  maxYear?: number;
}

interface YearHeaderProps {
  year: number;
  prevDisabled: boolean;
  nextDisabled: boolean;
  onPrevYear: () => void;
  onNextYear: () => void;
  onOpenYears: () => void;
}

/** Prev / current-year / next row above the month grid. */
const YearHeader = ({ year, prevDisabled, nextDisabled, onPrevYear, onNextYear, onOpenYears }: YearHeaderProps) => {
  const { knobProps } = useCalendarKnobs();
  const glyphColor = useGlyphColor();
  const { px } = knobProps.nestedControl;
  return (
    <View
      flexDirection="row"
      width={px * 7}
      alignItems="center"
      justifyContent="space-between">
      <CalendarChromeButton
        onPress={() => {
          if (!prevDisabled) {
            onPrevYear();
          }
        }}
        label={t('Previous year')}>
        <View opacity={prevDisabled ? 0.4 : 1}>
          <ChevronLeft
            size={knobProps.controlIcon.width}
            color={glyphColor}
          />
        </View>
      </CalendarChromeButton>

      <CalendarTextButton onPress={onOpenYears}>
        <Text
          color="color"
          {...knobProps.label}
          {...knobProps.textWeight}>
          {year}
        </Text>
      </CalendarTextButton>

      <CalendarChromeButton
        onPress={() => {
          if (!nextDisabled) {
            onNextYear();
          }
        }}
        label={t('Next year')}>
        <View opacity={nextDisabled ? 0.4 : 1}>
          <ChevronRight
            size={knobProps.controlIcon.width}
            color={glyphColor}
          />
        </View>
      </CalendarChromeButton>
    </View>
  );
};

const MonthPickerBody = (props: MonthPickerBodyProps) => {
  const { displayDate, selectedValue, onSelectMonth, onSetDisplayDate, minYear, maxYear } = props;
  const { knobProps } = useCalendarKnobs();
  const { px } = knobProps.nestedControl;
  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const year = displayDate.getFullYear();
  const [yearPageStart, setYearPageStart] = useState(() => year - (year % yearPageSize));

  const handleSelectMonth = useCallback(
    (month: number) => {
      onSelectMonth({ year, month });
    },
    [year, onSelectMonth],
  );

  const handleSelectYear = useCallback(
    (selectedYear: number) => {
      const newDate = new Date(displayDate);
      newDate.setDate(1);
      newDate.setFullYear(selectedYear);
      onSetDisplayDate(newDate);
      setViewMode('month');
    },
    [displayDate, onSetDisplayDate],
  );

  const handlePrevYear = useCallback(() => {
    const newDate = new Date(displayDate);
    newDate.setDate(1);
    newDate.setFullYear(newDate.getFullYear() - 1);
    if (minYear !== undefined && newDate.getFullYear() < minYear) {
      return;
    }
    onSetDisplayDate(newDate);
  }, [displayDate, onSetDisplayDate, minYear]);

  const handleNextYear = useCallback(() => {
    const newDate = new Date(displayDate);
    newDate.setDate(1);
    newDate.setFullYear(newDate.getFullYear() + 1);
    if (maxYear !== undefined && newDate.getFullYear() > maxYear) {
      return;
    }
    onSetDisplayDate(newDate);
  }, [displayDate, onSetDisplayDate, maxYear]);

  const { animation, animationKey } = useDateAnimation(year);

  if (viewMode === 'year') {
    return (
      <CalendarPanelFrame>
        <YearGrid
          yearPageStart={yearPageStart}
          selectedYear={year}
          onSelectYear={handleSelectYear}
          onPrevPage={() => {
            setYearPageStart((s) => s - yearPageSize);
          }}
          onNextPage={() => {
            setYearPageStart((s) => s + yearPageSize);
          }}
        />
      </CalendarPanelFrame>
    );
  }

  const prevDisabled = minYear !== undefined && year <= minYear;
  const nextDisabled = maxYear !== undefined && year >= maxYear;

  return (
    <CalendarPanelFrame>
      <View
        key={animationKey}
        flexDirection="column"
        alignItems="center"
        {...knobProps.gap}
        width={px * 7}
        {...animation}
        transition={knobProps.transition}>
        <YearHeader
          year={year}
          prevDisabled={prevDisabled}
          nextDisabled={nextDisabled}
          onPrevYear={handlePrevYear}
          onNextYear={handleNextYear}
          onOpenYears={() => {
            setViewMode('year');
          }}
        />

        <MonthGrid
          currentYear={year}
          selectedMonth={selectedValue?.year === year ? selectedValue.month : -1}
          onSelectMonth={handleSelectMonth}
        />
      </View>
    </CalendarPanelFrame>
  );
};

// ---------------------------------------------------------------------------
// MonthPicker — main exported component
// ---------------------------------------------------------------------------

export const MonthPicker = <
  TParentData,
  TName extends DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>> = undefined,
  TFormValidator extends Validator<TParentData> = undefined,
  TData extends DeepValue<TParentData, TName> = DeepValue<TParentData, TName>,
>(
  props: MonthPickerProps<TParentData, TName, TFieldValidator, TFormValidator, TData>,
) => {
  const bound = useBoundField(props);
  const {
    placeholder = t('Select month'),
    minYear,
    maxYear,
    disabled,
    required,
    size,
    readOnly,
    onChange,
    knobProps,
    id,
  } = bound;

  const [open, setOpen] = useState(false);
  const [selectedValue, setSelectedValue] = useState<MonthPickerValue | null>(null);
  const { displayDate, setDisplayDate } = useDateNavigation();
  const popoverRef = useRef<Popover>(null);

  const closePopover = useCallback(() => {
    setOpen(false);
    popoverRef.current?.close();
  }, []);

  // Display comes from `selectedValue`, which only user picks used to set —
  // a field value applied AFTER mount (create-mode seeding, setFieldValue,
  // even the Field-level defaultValue) never rendered. Adopt the live field
  // value without emitting onChange. Identity is preserved when the
  // month is unchanged so the close-on-select effect never re-fires.
  const adoptFieldValue = useCallback(
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- FieldValueSync's onSync contract is (value: unknown)
    (raw: unknown) => {
      const next = parseMonthPickerValue(raw);
      setSelectedValue((prev) => sameMonthValue(prev, next));
      if (next !== null) {
        closePopover();
      }
    },
    [closePopover],
  );

  const handleMonthSelect = useCallback(
    (value: MonthPickerValue, fieldChange?: FieldChange) => {
      if (minYear !== undefined && value.year < minYear) {
        return;
      }
      if (maxYear !== undefined && value.year > maxYear) {
        return;
      }
      setSelectedValue(value);
      fieldChange?.(value);
      onChange?.(value);
      closePopover();
    },
    [minYear, maxYear, closePopover, onChange],
  );

  const handleClear = useCallback(
    (fieldChange?: FieldChange) => {
      setSelectedValue(null);
      setDisplayDate(new Date());
      fieldChange?.(null);
      onChange?.(null);
    },
    [setDisplayDate, onChange],
  );

  const pickerContent = (fieldChange?: FieldChange) => (
    <MonthPickerBody
      displayDate={displayDate}
      selectedValue={selectedValue}
      onSelectMonth={(value) => {
        handleMonthSelect(value, fieldChange);
      }}
      onSetDisplayDate={setDisplayDate}
      minYear={minYear}
      maxYear={maxYear}
    />
  );

  const renderPopover = (hasError = false, blurHandler?: () => void, fieldChange?: FieldChange) => {
    if (readOnly) {
      return (
        <InputParts.Box>
          <InputParts.Area
            value={formatMonthDisplay(selectedValue)}
            readOnly
            aria-readonly="true"
            aria-required={required ? true : undefined}
            aria-invalid={hasError ? true : undefined}
            placeholder={placeholder}
          />
        </InputParts.Box>
      );
    }
    const handleOpenChange = (isOpen: boolean) => {
      setOpen(isOpen);
      if (!isOpen) {
        blurHandler?.();
      }
    };
    return (
      <DatePickerPopoverShell
        open={open}
        onOpenChange={handleOpenChange}
        popoverRef={popoverRef}
        disabled={disabled}
        trigger={
          <DatePickerInputTrigger
            value={formatMonthDisplay(selectedValue)}
            placeholder={placeholder}
            disabled={disabled}
            open={open}
            onReset={() => {
              handleClear(fieldChange);
            }}
            onButtonPress={() => {
              setOpen(true);
            }}
            error={hasError}
            // SB-KS-04: without the field id the sibling FieldLayout label's
            // `htmlFor` resolves to nothing — a dangling label and a control
            // with no accessible name. Carrying it also lets the Label wire
            // `aria-labelledby`, which is the only name source (see
            // fieldLayout.tsx).
            id={id}
            aria-required={required ? true : undefined}
            aria-invalid={hasError ? true : undefined}
          />
        }
        clearValue={formatMonthDisplay(selectedValue)}
        onClear={() => {
          handleClear(fieldChange);
        }}>
        {pickerContent(fieldChange)}
      </DatePickerPopoverShell>
    );
  };

  return (
    <PickerFieldShell<MonthPickerValue | null>
      bound={bound}
      inputSize={size ?? knobProps.sizeToken}
      renderSync={(value) => (
        <FieldValueSync
          value={value}
          onSync={adoptFieldValue}
        />
      )}
      renderControl={renderPopover}
    />
  );
};
