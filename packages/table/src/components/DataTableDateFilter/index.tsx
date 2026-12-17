import {
  CalendarIcon,
  CalendarDotsIcon,
  CalendarBlankIcon,
  CaretDownIcon,
  ClockIcon,
  XIcon,
} from '@phosphor-icons/react';
import { Button, DatePicker, FloatingPanel } from '@repo/forms';
import { formatAbsoluteDate, parseCalendarDate, useResolvedKnobs } from '@repo/theme';
import { ScrollView } from '@repo/ui';
import React, { useState, useMemo } from 'react';
import { Separator, Text, View, XStack, YStack, getTokens, getVariableValue } from 'tamagui';

import { t } from '../../shared/t';
import { iconSizeForToken } from '../../utils/chrome-icons';

export type DateFilterOperator =
  | 'is'
  | 'isNot'
  | 'isBefore'
  | 'isAfter'
  | 'isOnOrBefore'
  | 'isOnOrAfter'
  | 'isBetween'
  | 'isToday'
  | 'isYesterday'
  | 'isTomorrow'
  | 'isThisWeek'
  | 'isLastWeek'
  | 'isNextWeek'
  | 'isThisMonth'
  | 'isLastMonth'
  | 'isNextMonth'
  | 'isThisYear'
  | 'isLastYear'
  | 'isNextYear'
  | 'isEmpty'
  | 'isNotEmpty';

export interface DateFilterValue {
  operator: DateFilterOperator;
  /** ISO date string */
  value?: string;
  /** For range operators */
  values?: [string, string];
}

export interface DateFilterPreset {
  id: string;
  label: string;
  operator: DateFilterOperator;
  value?: string;
  values?: [string, string];
  icon?: React.ReactNode;
}

export interface DataTableDateFilterProps {
  value?: DateFilterValue;
  onChange?: (value?: DateFilterValue) => void;
  placeholder?: string;
  disabled?: boolean;
  showPresets?: boolean;
  customPresets?: DateFilterPreset[];
  /** For display formatting */
  dateFormat?: string;
  minDate?: Date;
  maxDate?: Date;
}

// LC-10: the preset window clips on whole-row boundaries only — its max
// height is an exact multiple of the row height (plus in-between gaps),
// never a fractional row. The scrollbar is the affordance for the rest.
const PRESET_VISIBLE_ROWS = 4;
const PRESET_ROW_GAP_TOKEN = '$1';

const EMPTY_PRESETS: DateFilterPreset[] = [];

const DAY_MS = 24 * 60 * 60 * 1000;

const bySizeToken = (sz: string, small: number, medium: number, large: number) => {
  if (sz === '$3') {
    return small;
  }
  if (sz === '$5') {
    return large;
  }
  return medium;
};

/** LC-40: while disabled, the placeholder tier ($color10) drops below AA on the washed chrome — pin to the lowest AA step. */
const triggerLabelColor = (disabled: boolean, hasValue: boolean) => {
  if (disabled) {
    return '$color11';
  }
  return hasValue ? undefined : '$color10';
};

// House absolute register (LC-12 / DF-14) — one formatter owns every absolute date.
const formatDate = (dateString: string) => {
  const formatted = formatAbsoluteDate(dateString, { year: 'always' });
  return formatted === '' ? dateString : formatted;
};

type DateFilterDescriber = (value: DateFilterValue, placeholder: string) => string;

/** Label for an operator that names one date; a missing date reads as the placeholder. */
const datedLabel =
  (label: (date: string) => string): DateFilterDescriber =>
  (filter, placeholder) =>
    filter.value === undefined || filter.value === '' ? placeholder : label(formatDate(filter.value));

const fixedLabel =
  (label: () => string): DateFilterDescriber =>
  () =>
    label();

const DATE_FILTER_DESCRIBERS: Partial<Record<DateFilterOperator, DateFilterDescriber>> = {
  is: datedLabel((date) => t('Is {{date}}', { date })),
  isNot: datedLabel((date) => t('Is not {{date}}', { date })),
  isBefore: datedLabel((date) => t('Before {{date}}', { date })),
  isAfter: datedLabel((date) => t('After {{date}}', { date })),
  isOnOrBefore: datedLabel((date) => t('On or before {{date}}', { date })),
  isOnOrAfter: datedLabel((date) => t('On or after {{date}}', { date })),
  isBetween: ({ values }, placeholder) =>
    values
      ? t('{{start}} - {{end}}', {
          start: formatDate(values[0]),
          end: formatDate(values[1]),
        })
      : placeholder,
  isToday: fixedLabel(() => t('Today')),
  isYesterday: fixedLabel(() => t('Yesterday')),
  isTomorrow: fixedLabel(() => t('Tomorrow')),
  isThisWeek: fixedLabel(() => t('This week')),
  isLastWeek: fixedLabel(() => t('Last week')),
  isNextWeek: fixedLabel(() => t('Next week')),
  isThisMonth: fixedLabel(() => t('This month')),
  isLastMonth: fixedLabel(() => t('Last month')),
  isNextMonth: fixedLabel(() => t('Next month')),
  isThisYear: fixedLabel(() => t('This year')),
  isLastYear: fixedLabel(() => t('Last year')),
  isNextYear: fixedLabel(() => t('Next year')),
  isEmpty: fixedLabel(() => t('Is empty')),
  isNotEmpty: fixedLabel(() => t('Is not empty')),
};

const describeDateFilter = (value: DateFilterValue | undefined, placeholder: string) => {
  if (!value) {
    return placeholder;
  }
  const describe = DATE_FILTER_DESCRIBERS[value.operator];
  return describe ? describe(value, placeholder) : placeholder;
};

// Built-in date presets
const makeDefaultPresets = (iconPx: number): DateFilterPreset[] => [
  {
    id: 'today',
    label: t('Today'),
    operator: 'isToday',
    icon: <CalendarIcon size={iconPx} />,
  },
  {
    id: 'yesterday',
    label: t('Yesterday'),
    operator: 'isYesterday',
    icon: <CalendarIcon size={iconPx} />,
  },
  {
    id: 'thisWeek',
    label: t('This Week'),
    operator: 'isThisWeek',
    icon: <CalendarDotsIcon size={iconPx} />,
  },
  {
    id: 'thisMonth',
    label: t('This Month'),
    operator: 'isThisMonth',
    icon: <CalendarDotsIcon size={iconPx} />,
  },
  {
    id: 'last7days',
    label: t('Last 7 Days'),
    operator: 'isBetween',
    values: [new Date(Date.now() - 7 * DAY_MS).toISOString(), new Date().toISOString()],
    icon: <CalendarBlankIcon size={iconPx} />,
  },
  {
    id: 'last30days',
    label: t('Last 30 Days'),
    operator: 'isBetween',
    values: [new Date(Date.now() - 30 * DAY_MS).toISOString(), new Date().toISOString()],
    icon: <CalendarBlankIcon size={iconPx} />,
  },
  {
    id: 'empty',
    label: t('Is Empty'),
    operator: 'isEmpty',
    icon: <XIcon size={iconPx} />,
  },
  {
    id: 'notEmpty',
    label: t('Is Not Empty'),
    operator: 'isNotEmpty',
    icon: <ClockIcon size={iconPx} />,
  },
];

// Date Filter Utilities

const startOfDay = (date: Date): Date => {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  return day;
};

const endOfDay = (date: Date): Date => {
  const day = new Date(date);
  day.setHours(23, 59, 59, 999);
  return day;
};

/** The concrete calendar window a date filter covers; a missing side is null. */
export interface DateFilterRange {
  start: Date | null;
  end: Date | null;
}

interface DateWindow {
  start: Date;
  end: Date;
}

const emptyRange = (): DateFilterRange => ({ start: null, end: null });

const dayWindow = (today: Date, offsetDays: number): DateWindow => {
  const day = new Date(today);
  day.setDate(day.getDate() + offsetDays);
  return { start: day, end: endOfDay(day) };
};

const weekWindow = (today: Date, offsetWeeks: number): DateWindow => {
  // Same week boundaries as applyDateFilter: weeks start on Sunday.
  const weekStart = new Date(today);
  weekStart.setDate(today.getDate() - today.getDay() + offsetWeeks * 7);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 6);
  return { start: weekStart, end: endOfDay(weekEnd) };
};

const monthWindow = (today: Date, offsetMonths: number): DateWindow => {
  const start = new Date(today.getFullYear(), today.getMonth() + offsetMonths, 1);
  const end = new Date(today.getFullYear(), today.getMonth() + offsetMonths + 1, 0);
  return { start, end: endOfDay(end) };
};

const yearWindow = (today: Date, offsetYears: number): DateWindow => {
  const start = new Date(today.getFullYear() + offsetYears, 0, 1);
  const end = new Date(today.getFullYear() + offsetYears, 11, 31);
  return { start, end: endOfDay(end) };
};

interface DateFilterContext {
  today: Date;
  value?: string;
  values?: [string, string];
}

type DateFilterRangeResolver = (ctx: DateFilterContext) => DateFilterRange;

const openEndedAfter: DateFilterRangeResolver = ({ value }) => ({ start: parseCalendarDate(value), end: null });
const openEndedBefore: DateFilterRangeResolver = ({ value }) => ({ start: null, end: parseCalendarDate(value) });
const relativeWindow =
  (window: (today: Date, offset: number) => DateWindow, offset: number): DateFilterRangeResolver =>
  ({ today }) =>
    window(today, offset);

// Same day-grid parse applyDateFilter matches on, so the pickers open on the
// day a date-only comparand names rather than the UTC instant it would be.
// Negations and emptiness (isNot/isEmpty/isNotEmpty) intentionally have no
// resolver and share the no-window default.
const DATE_RANGE_RESOLVERS: Partial<Record<DateFilterOperator, DateFilterRangeResolver>> = {
  isBetween: ({ values }) => ({ start: parseCalendarDate(values?.[0]), end: parseCalendarDate(values?.[1]) }),
  is: ({ value }) => {
    const date = parseCalendarDate(value);
    return date ? { start: date, end: date } : emptyRange();
  },
  isAfter: openEndedAfter,
  isOnOrAfter: openEndedAfter,
  isBefore: openEndedBefore,
  isOnOrBefore: openEndedBefore,
  isToday: relativeWindow(dayWindow, 0),
  isYesterday: relativeWindow(dayWindow, -1),
  isTomorrow: relativeWindow(dayWindow, 1),
  isThisWeek: relativeWindow(weekWindow, 0),
  isLastWeek: relativeWindow(weekWindow, -1),
  isNextWeek: relativeWindow(weekWindow, 1),
  isThisMonth: relativeWindow(monthWindow, 0),
  isLastMonth: relativeWindow(monthWindow, -1),
  isNextMonth: relativeWindow(monthWindow, 1),
  isThisYear: relativeWindow(yearWindow, 0),
  isLastYear: relativeWindow(yearWindow, -1),
  isNextYear: relativeWindow(yearWindow, 1),
};

/**
 * Resolve the concrete calendar window a DateFilterValue covers, used to
 * populate the custom-range DatePickers (spec tasks 7.2/7.3): presets and
 * relative operators (isToday, isThisWeek, …) resolve against `now` with the
 * same boundaries applyDateFilter matches on; open-ended operators leave the
 * missing side null; negations/emptiness have no contiguous window.
 */
export const resolveDateFilterRange = (
  filterValue: DateFilterValue | undefined,
  now: Date = new Date(),
): DateFilterRange => {
  if (!filterValue) {
    return emptyRange();
  }
  const { operator, value, values } = filterValue;
  const resolve = DATE_RANGE_RESOLVERS[operator];
  return resolve ? resolve({ today: startOfDay(now), value, values }) : emptyRange();
};

export const DataTableDateFilter = ({
  value,
  onChange,
  placeholder = t('Filter by date...'),
  disabled = false,
  showPresets = true,
  customPresets = EMPTY_PRESETS,
  dateFormat: _dateFormat = 'MMM dd, yyyy',
  minDate,
  maxDate,
}: DataTableDateFilterProps) => {
  const { knobProps } = useResolvedKnobs();
  const sz = knobProps.sizeToken;
  const iconPx = iconSizeForToken(sz);
  const triggerMinWidth = bySizeToken(sz, 160, 200, 240);
  const popoverMinWidth = bySizeToken(sz, 280, 320, 360);
  // Row height derives from the same size token the preset Buttons render
  // at, so the whole-row window stays exact under every size knob.
  const tokens = getTokens({ prefixed: true });
  const rowHeightValue: unknown = getVariableValue(tokens.size[sz] ?? tokens.size.$true);
  const rowGapValue: unknown = getVariableValue(tokens.space[PRESET_ROW_GAP_TOKEN]);
  const presetRowHeight = Math.round(Number(rowHeightValue));
  const presetRowGap = Math.round(Number(rowGapValue));
  const presetListMaxHeight = PRESET_VISIBLE_ROWS * presetRowHeight + (PRESET_VISIBLE_ROWS - 1) * presetRowGap;
  const [isOpen, setIsOpen] = useState(false);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);

  const allPresets = [...makeDefaultPresets(iconPx), ...customPresets];

  // LC-21 (owner adjudication 2026-08-12): a filter panel composes multiple
  // picks — selection applies live and never dismisses. The panel closes only
  // on dismissal intent: outside click, Escape, or the trigger toggle.
  const handlePresetSelect = (preset: DateFilterPreset) => {
    const newValue: DateFilterValue = {
      operator: preset.operator,
      value: preset.value,
      values: preset.values,
    };
    setActivePresetId(preset.id);
    onChange?.(newValue);
  };

  const handleCustomDateSelect = (dateValue: string, operator: DateFilterOperator = 'is') => {
    const newValue: DateFilterValue = {
      operator,
      value: dateValue,
    };
    // Custom commits take over from the preset (7.3 two-way sync).
    setActivePresetId(null);
    onChange?.(newValue);
  };

  const handleDateRangeSelect = (startDate: string, endDate: string) => {
    const newValue: DateFilterValue = {
      operator: 'isBetween',
      values: [startDate, endDate],
    };
    setActivePresetId(null);
    onChange?.(newValue);
  };

  // The custom-range pickers are controlled from the SAME filter value the
  // trigger label reads (7.2/7.3): a preset pick populates them through this
  // resolved window, and a manual pick starts from the preset's dates.
  const pickerRange = useMemo(() => resolveDateFilterRange(value), [value]);

  // Canonical LC-14 onChange from the pickers commits live (LC-21: the filter
  // panel stays open while composing; the DatePicker's own calendar popover is
  // a single-value picker that closes itself on pick). Custom picks commit on
  // day boundaries so the filter matches exactly the dates the pickers show.
  const commitCustomRange = (start: Date | null, end: Date | null) => {
    setActivePresetId(null);
    if (start && end) {
      handleDateRangeSelect(startOfDay(start).toISOString(), endOfDay(end).toISOString());
    } else if (start) {
      onChange?.({ operator: 'isOnOrAfter', value: startOfDay(start).toISOString() });
    } else if (end) {
      onChange?.({ operator: 'isOnOrBefore', value: endOfDay(end).toISOString() });
    } else {
      onChange?.();
    }
  };

  const handleStartDatePick = (date: Date | null) => {
    // Picking a start past the current end starts a new range.
    const end = date && pickerRange.end && pickerRange.end < startOfDay(date) ? null : pickerRange.end;
    commitCustomRange(date, end);
  };

  const handleEndDatePick = (date: Date | null) => {
    // Picking an end before the current start starts a new range.
    const start = date && pickerRange.start && pickerRange.start > endOfDay(date) ? null : pickerRange.start;
    commitCustomRange(start, date);
  };

  const handleClear = () => {
    setActivePresetId(null);
    onChange?.();
  };

  const trigger = (
    <Button
      size={knobProps.sizeToken}
      disabled={disabled}
      icon={<CalendarIcon size={iconPx} />}
      justifyContent="flex-start"
      minWidth={triggerMinWidth}>
      <Text
        flex={1}
        textAlign="left"
        color={triggerLabelColor(disabled, value !== undefined)}
        fontSize="$3"
        numberOfLines={1}>
        {describeDateFilter(value, placeholder)}
      </Text>
      <CaretDownIcon size={iconPx} />
    </Button>
  );

  return (
    // LC-06: anchored editor. FloatingPanel attaches flush to the trigger
    // (MPO-38 cover contract), clamps inside the viewport and becomes a sheet
    // at 640 and below.
    <FloatingPanel
      open={isOpen}
      onOpenChange={setIsOpen}
      trigger={trigger}
      scrollable>
      <YStack
        {...knobProps.gapLg}
        minWidth={popoverMinWidth}
        data-dismiss-class="compose">
        <XStack
          justifyContent="space-between"
          alignItems="center">
          <Text
            {...knobProps.label}
            fontWeight="400">
            {t('Date Filter')}
          </Text>
          {value && (
            <Button
              size={knobProps.sizeToken}
              onPress={handleClear}
              icon={<XIcon size={iconPx} />}>
              {t('Clear')}
            </Button>
          )}
        </XStack>

        {/* Quick Presets */}
        {showPresets && (
          <YStack gap="$2">
            <Text
              {...knobProps.label}
              fontWeight="400">
              {t('Quick Filters')}
            </Text>
            <ScrollView maxHeight={presetListMaxHeight}>
              <YStack gap={PRESET_ROW_GAP_TOKEN}>
                {allPresets.map((preset) => (
                  <Button
                    key={preset.id}
                    size={knobProps.sizeToken}
                    justifyContent="flex-start"
                    onPress={() => {
                      handlePresetSelect(preset);
                    }}
                    {...(activePresetId === preset.id
                      ? { theme: 'accent' as const, backgroundColor: '$background' }
                      : undefined)}>
                    <Text fontSize="$3">{preset.label}</Text>
                  </Button>
                ))}
              </YStack>
            </ScrollView>
          </YStack>
        )}

        <Separator />

        {/* Custom Date Selection */}
        <YStack {...knobProps.gap}>
          <Text
            {...knobProps.label}
            fontWeight="400">
            {t('Custom Date')}
          </Text>

          <XStack gap="$2">
            <Button
              flex={1}
              size={knobProps.sizeToken}
              onPress={() => {
                handleCustomDateSelect(new Date().toISOString(), 'is');
              }}>
              {t('Today')}
            </Button>
            <Button
              flex={1}
              size={knobProps.sizeToken}
              onPress={() => {
                handleCustomDateSelect(new Date(Date.now() - DAY_MS).toISOString(), 'is');
              }}>
              {t('Yesterday')}
            </Button>
          </XStack>

          {/* Date Range */}
          <YStack gap="$2">
            <Text
              {...knobProps.label}
              fontWeight="400">
              {t('Date Range')}
            </Text>
            <XStack gap="$2">
              <Button
                flex={1}
                size={knobProps.sizeToken}
                onPress={() => {
                  handleDateRangeSelect(new Date(Date.now() - 7 * DAY_MS).toISOString(), new Date().toISOString());
                }}>
                {t('Last 7 days')}
              </Button>
              <Button
                flex={1}
                size={knobProps.sizeToken}
                onPress={() => {
                  handleDateRangeSelect(new Date(Date.now() - 30 * DAY_MS).toISOString(), new Date().toISOString());
                }}>
                {t('Last 30 days')}
              </Button>
            </XStack>
          </YStack>

          {/* DatePicker-based Custom Range Selection */}
          <YStack gap="$2">
            <Text
              {...knobProps.label}
              fontWeight="400">
              {t('Custom Range')}
            </Text>
            <XStack gap="$2">
              <View
                flex={1}
                data-testid="start-date-picker">
                <DatePicker
                  placeholder={t('Start date')}
                  label={t('From')}
                  minDate={minDate}
                  maxDate={maxDate}
                  value={pickerRange.start ?? null}
                  onChange={handleStartDatePick}
                />
              </View>
              <View
                flex={1}
                data-testid="end-date-picker">
                <DatePicker
                  placeholder={t('End date')}
                  label={t('To')}
                  minDate={minDate}
                  maxDate={maxDate}
                  value={pickerRange.end ?? null}
                  onChange={handleEndDatePick}
                />
              </View>
            </XStack>
          </YStack>
        </YStack>
      </YStack>
    </FloatingPanel>
  );
};

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

type DateFilterMatcher = (itemDate: Date, ctx: DateFilterContext) => boolean;

/** Compares the row date to the parsed comparand; an unusable comparand matches nothing. */
const compareToValue =
  (compare: (itemDate: Date, on: Date) => boolean): DateFilterMatcher =>
  (itemDate, { value }) => {
    const on = parseCalendarDate(value);
    return on ? compare(itemDate, on) : false;
  };

const inWindow =
  (window: (today: Date, offset: number) => DateWindow, offset: number): DateFilterMatcher =>
  (itemDate, { today }) => {
    // Week windows are day-granular like isToday/isThisMonth: the last day
    // counts in full (endOfDay), not only its first midnight instant.
    const { start, end } = window(today, offset);
    return itemDate >= start && itemDate <= end;
  };

const onDayOffset =
  (offsetDays: number): DateFilterMatcher =>
  (itemDate, { today }) => {
    const day = new Date(today);
    day.setDate(day.getDate() + offsetDays);
    return sameDay(itemDate, day);
  };

const inMonthOffset =
  (offsetMonths: number): DateFilterMatcher =>
  (itemDate, { today }) => {
    const month = new Date(today.getFullYear(), today.getMonth() + offsetMonths);
    return itemDate.getMonth() === month.getMonth() && itemDate.getFullYear() === month.getFullYear();
  };

const inYearOffset =
  (offsetYears: number): DateFilterMatcher =>
  (itemDate, { today }) =>
    itemDate.getFullYear() === today.getFullYear() + offsetYears;

// A row reaching a matcher has a value (blank rows return before dispatch), so
// isEmpty never matches and isNotEmpty always does. An operator without a
// matcher admits every row.
const DATE_FILTER_MATCHERS: Partial<Record<DateFilterOperator, DateFilterMatcher>> = {
  is: compareToValue(sameDay),
  // An unusable comparand still excludes nothing, as it always did.
  isNot: (itemDate, { value }) => {
    if (value === undefined || value === '') {
      return false;
    }
    const on = parseCalendarDate(value);
    return !on || !sameDay(itemDate, on);
  },
  isBefore: compareToValue((itemDate, on) => itemDate < on),
  isAfter: compareToValue((itemDate, on) => itemDate > on),
  isOnOrBefore: compareToValue((itemDate, on) => itemDate <= on),
  isOnOrAfter: compareToValue((itemDate, on) => itemDate >= on),
  isBetween: (itemDate, { values }) => {
    const from = parseCalendarDate(values?.[0]);
    const to = parseCalendarDate(values?.[1]);
    return from && to ? itemDate >= from && itemDate <= to : false;
  },
  isToday: onDayOffset(0),
  isYesterday: onDayOffset(-1),
  isTomorrow: onDayOffset(1),
  isThisWeek: inWindow(weekWindow, 0),
  isLastWeek: inWindow(weekWindow, -1),
  isNextWeek: inWindow(weekWindow, 1),
  isThisMonth: inMonthOffset(0),
  isLastMonth: inMonthOffset(-1),
  isNextMonth: inMonthOffset(1),
  isThisYear: inYearOffset(0),
  isLastYear: inYearOffset(-1),
  isNextYear: inYearOffset(1),
  isEmpty: () => false,
  isNotEmpty: () => true,
};

export const applyDateFilter = <T,>(data: T[], columnKey: keyof T, filterValue?: DateFilterValue): T[] => {
  if (!filterValue) {
    return data;
  }

  const { operator, value, values } = filterValue;
  const matches = DATE_FILTER_MATCHERS[operator];

  return data.filter((item) => {
    const itemValue = item[columnKey];
    const hasValue = Boolean(itemValue);
    if (!hasValue) {
      return operator === 'isEmpty';
    }

    // Rows and comparands share the day-grid parse. A date-only "YYYY-MM-DD"
    // names a calendar day, and `new Date()` reads that as UTC midnight — the
    // previous local day west of UTC, mid-afternoon east of it — while every
    // window below is built from local parts. Parsed apart, the two sides
    // disagree by a day and the filter drops or admits a day of rows.
    // SAFETY: date columns carry a Date, ISO string or epoch — the DateInput shapes parseCalendarDate accepts; anything else parses to null below.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- row values are generic T[keyof T]; the column contract makes them date inputs
    const itemDate = parseCalendarDate(itemValue as string);
    if (!itemDate) {
      return false;
    }
    if (!matches) {
      return true;
    }
    return matches(itemDate, { today: startOfDay(new Date()), value, values });
  });
};

// Hook for Date Filtering

export interface UseDateFilterOptions<T = unknown> {
  data: T[];
  columnKey: keyof T;
  initialFilter?: DateFilterValue;
  onFilterChange?: (filteredData: T[], filter: DateFilterValue | undefined) => void;
}

export interface UseDateFilterReturn<T = unknown> {
  filteredData: T[];
  filterValue: DateFilterValue | undefined;
  setFilterValue: (value: DateFilterValue | undefined) => void;
  clearFilter: () => void;
  isFiltered: boolean;
}

export const useDateFilter = <T,>({
  data,
  columnKey,
  initialFilter,
  onFilterChange,
}: UseDateFilterOptions<T>): UseDateFilterReturn<T> => {
  const [filterValue, setFilterValue] = useState<DateFilterValue | undefined>(initialFilter);

  const filteredData = useMemo(() => {
    if (!filterValue) {
      return data;
    }
    return applyDateFilter(data, columnKey, filterValue);
  }, [data, columnKey, filterValue]);

  React.useEffect(() => {
    // oxlint-disable-next-line react-doctor/no-pass-data-to-parent, react-doctor/no-pass-live-state-to-parent -- onFilterChange is the hook's public notify-after-filter contract
    onFilterChange?.(filteredData, filterValue);
  }, [filteredData, filterValue, onFilterChange]);

  const clearFilter = React.useCallback(() => {
    setFilterValue(undefined);
  }, []);

  return {
    filteredData,
    filterValue,
    setFilterValue,
    clearFilter,
    isFiltered: !!filterValue,
  };
};
