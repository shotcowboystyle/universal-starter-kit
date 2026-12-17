import { CalendarBlankIcon, CaretLeftIcon, CaretRightIcon, ClockIcon, XIcon } from '@phosphor-icons/react';
import {
  ensureFocusVisibleRing,
  formatAbsoluteDate,
  getMonthNames,
  useAccentOnSurface,
  useGlyphColor,
  useResolvedKnobs,
} from '@repo/theme';
import { useCallback, useMemo, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { AnimatePresence, Text, View, isWeb } from 'tamagui';

import { FloatingPanel, floatingPanelActionProps, isNestedPanelAction } from '../../FloatingPanel';
import type { PanelActionEvent } from '../../FloatingPanel/nested-action';
import { Input as InputParts } from '../../InputParts';
import { formCommonColors } from '../../shared/color-ramps';
import { splitNestedControl } from '../../shared/split-nested-control';
import { t } from '../../shared/t';

import { arrowKeyDelta } from './grid-keys';
import { dispatchTriggerKey } from './trigger-keys';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ViewMode = 'day' | 'month' | 'year';

export interface CalendarData {
  year: number;
  month: number;
  monthName: string;
  days: Date[];
  today: Date;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// oxlint-disable-next-line react-doctor/only-export-components -- shared calendar primitives and constants are co-located with the components by design; consumers import both from './parts'
export const weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
// oxlint-disable-next-line react-doctor/only-export-components -- shared calendar primitives and constants are co-located with the components by design; consumers import both from './parts'
export const months = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const yearPageSize = 12;

// ---------------------------------------------------------------------------
// Styled sub-components
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// useDateAnimation — smooth directional transitions
// ---------------------------------------------------------------------------

const directionOf = (current: string | number, prev: string | number): -1 | 0 | 1 => {
  if (current > prev) {
    return 1;
  }
  return current < prev ? -1 : 0;
};

export const useDateAnimation = (current: string | number) => {
  const [tracked, setTracked] = useState<{ value: string | number; direction: -1 | 0 | 1 }>({
    value: current,
    direction: 0,
  });
  let { direction } = tracked;
  if (tracked.value !== current) {
    direction = directionOf(current, tracked.value);
    setTracked({ value: current, direction });
  }

  const animation = useMemo(
    () => ({
      enterStyle: { opacity: 0, x: direction * 15 },
      exitStyle: { opacity: 0, x: direction * -15 },
    }),
    [direction],
  );

  return { animation, animationKey: current };
};

// ---------------------------------------------------------------------------
// useCalendarData — compute calendar grid for a given month
// ---------------------------------------------------------------------------

// Picker headers speak the house month register, not
// a locale pinned to en-US at the call site.
const monthNames = getMonthNames();

export const useCalendarData = (displayDate: Date): CalendarData =>
  useMemo(() => {
    const year = displayDate.getFullYear();
    const month = displayDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    // Whole weeks: pad back to the Sunday before the 1st and forward to the Saturday after the last day.
    const dayCount = firstDay.getDay() + lastDay.getDate() + (6 - lastDay.getDay());
    const days = Array.from({ length: dayCount }, (_, i) => new Date(year, month, 1 - firstDay.getDay() + i));

    return {
      year,
      month,
      monthName: monthNames[month],
      days,
      // oxlint-disable-next-line react/purity -- "today" is the wall clock by definition; recomputed whenever the displayed month changes
      today: new Date(),
    };
  }, [displayDate]);

// ---------------------------------------------------------------------------
// useDateNavigation — shared month/display date management
// ---------------------------------------------------------------------------

export const useDateNavigation = (initialDate?: Date) => {
  const [displayDate, setDisplayDate] = useState<Date>(() => initialDate ?? new Date());

  const navigateMonth = useCallback((direction: 'prev' | 'next') => {
    setDisplayDate((prev) => {
      const next = new Date(prev);
      next.setDate(1);
      next.setMonth(next.getMonth() + (direction === 'prev' ? -1 : 1));
      return next;
    });
  }, []);

  return { displayDate, setDisplayDate, navigateMonth };
};

// ---------------------------------------------------------------------------
// toWeeks — split days array into 7-day rows
// ---------------------------------------------------------------------------

// oxlint-disable-next-line react-doctor/only-export-components -- shared calendar primitives and constants are co-located with the components by design; consumers import both from './parts'
export const toWeeks = (days: Date[]): Date[][] => {
  const result: Date[][] = [];
  for (let i = 0; i < days.length; i += 7) {
    result.push(days.slice(i, i + 7));
  }
  return result;
};

// ---------------------------------------------------------------------------
// isSameDay — date comparison utility
// ---------------------------------------------------------------------------

// oxlint-disable-next-line react-doctor/only-export-components -- shared calendar primitives and constants are co-located with the components by design; consumers import both from './parts'
export const isSameDay = (a: Date | null | undefined, b: Date | null | undefined): boolean => {
  if (!a || !b) {
    return false;
  }
  return a.toDateString() === b.toDateString();
};

// ---------------------------------------------------------------------------
// dayCellRadius — binary-pointy day cells
// ---------------------------------------------------------------------------

/**
 * Day cells are circular by default; at the "none" borderRadius knob they go
 * square (binary-pointy, same contract as Switch/Radio). Inline style so a
 * consumer `circular` variant cannot expand past the nested-control box.
 */
// oxlint-disable-next-line react-doctor/only-export-components -- shared calendar primitives and constants are co-located with the components by design; consumers import both from './parts'
export const dayCellRadius = (knobProps: { pointy?: boolean }) => ({
  style: { borderRadius: knobProps.pointy ? 0 : 9999 },
});

/** Calendar chrome sits one density step below the page. */
export const useCalendarKnobs = () => useResolvedKnobs({ compact: true });

/** Overlay/dialog calendar frame: compact padding + a 7-cell content width. */
export const CalendarPanelFrame = ({ children }: { children: ReactNode }) => {
  const { knobProps } = useCalendarKnobs();
  const { px } = knobProps.nestedControl;
  return (
    <View
      flexDirection="column"
      alignItems="center"
      {...knobProps.gap}
      minWidth={px * 7}
      alignSelf="center"
      {...knobProps.panelPadding}
      data-testid="date-picker-calendar">
      {children}
    </View>
  );
};

interface KeyEventLike {
  key?: string;
  preventDefault?: () => void;
}

// The defaulted event keeps the handler assignable to the zero-arg `onKeyDown` type View exposes.
const calendarKeyHandler =
  (onPress: () => void) =>
  (e: KeyEventLike = {}) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault?.();
      onPress();
    }
  };

export const CalendarChromeButton = ({
  onPress,
  label,
  children,
}: {
  onPress: () => void;
  label: string;
  children: ReactNode;
}) => {
  const { knobProps } = useCalendarKnobs();
  const { hitSlop, box } = splitNestedControl(knobProps.nestedControl);
  return (
    <View
      {...box}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View is the cross-platform primitive (no native <button> on RN); role supplies the accessibility semantics
      role="button"
      aria-label={label}
      cursor="pointer"
      alignItems="center"
      justifyContent="center"
      onPress={onPress}
      outlineWidth={0}
      focusStyle={{ outlineWidth: 0 }}
      focusVisibleStyle={ensureFocusVisibleRing()}
      {...(isWeb ? {} : { hitSlop })}
      {...(isWeb ? { tabIndex: 0, onKeyDown: calendarKeyHandler(onPress) } : { accessible: true })}>
      {children}
    </View>
  );
};

export const CalendarTextButton = ({ onPress, children }: { onPress: () => void; children: ReactNode }) => (
  <View
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View is the cross-platform primitive (no native <button> on RN); role supplies the accessibility semantics
    role="button"
    cursor="pointer"
    paddingVertical={2}
    paddingHorizontal={4}
    onPress={onPress}
    outlineWidth={0}
    focusStyle={{ outlineWidth: 0 }}
    focusVisibleStyle={ensureFocusVisibleRing()}
    {...(isWeb ? { tabIndex: 0, onKeyDown: calendarKeyHandler(onPress) } : { accessible: true })}>
    {children}
  </View>
);

export const CalendarDaySlot = ({ children }: { children?: ReactNode }) => {
  const { knobProps } = useCalendarKnobs();
  const { px } = knobProps.nestedControl;
  return (
    <View
      width={px}
      height={px}
      justifyContent="center"
      alignItems="center"
      position="relative">
      {children}
    </View>
  );
};

export const CalendarWeekRow = ({ children }: { children: ReactNode }) => {
  const { knobProps } = useCalendarKnobs();
  const { px } = knobProps.nestedControl;
  return (
    <View
      flexDirection="row"
      width={px * 7}>
      {children}
    </View>
  );
};

const TRANSPARENT = 'transparent';
const POINTER_NONE = 'none';
const BACKGROUND_TOKEN = '$background';

const dayCellOpacity = (disabled = false, dimmed = false): number => {
  if (disabled) {
    return 0.5;
  }
  return dimmed ? 0.45 : 1;
};

const unselectedTextColor = (accentText: string, today = false) => (today ? accentText : formCommonColors.text);

interface DayCellFlags {
  selected?: boolean;
  today?: boolean;
  disabled?: boolean;
  dimmed?: boolean;
}

const dayCellA11yProps = ({ selected, today, disabled }: DayCellFlags) => ({
  'aria-disabled': disabled ? true : undefined,
  'aria-pressed': selected ? true : undefined,
  'aria-current': today ? ('date' as const) : undefined,
  cursor: disabled ? ('not-allowed' as const) : ('pointer' as const),
});

const dayCellSurfaceProps = (
  { selected, today, disabled, dimmed }: DayCellFlags,
  selectedBackground: string | undefined,
  accentText: string,
) => {
  const showTodayMark = !!today && !selected;
  return {
    // Adjacent-month spill uses this file's 0.45 day-cell dim.
    // Unavailable (min/max or multi-select cap) uses the 0.5 disabled
    // idiom from the Today control and the trigger Box. Unavailable
    // wins when both apply so an out-of-range adjacent day does not
    // look like a pickable spill-over day. Bento paints this state
    // identical to a choosable cell; we do not adopt that.
    opacity: dayCellOpacity(disabled, dimmed),
    pointerEvents: disabled ? POINTER_NONE : 'auto',
    backgroundColor: selected ? (selectedBackground ?? BACKGROUND_TOKEN) : TRANSPARENT,
    theme: selected ? 'accent' : undefined,
    borderWidth: showTodayMark ? 2 : 0,
    borderColor: showTodayMark ? accentText : TRANSPARENT,
  } as const;
};

interface DayCellPlatformInput {
  disabled?: boolean;
  tabIndex?: number;
  hitSlop: ReturnType<typeof splitNestedControl>['hitSlop'];
  onPress: () => void;
  onKeyDown?: (e: KeyEventLike) => void;
}

/** Web gets roving tabIndex + key handling; native gets hit slop + accessible. */
const dayCellPlatformProps = ({ disabled, tabIndex, hitSlop, onPress, onKeyDown }: DayCellPlatformInput) =>
  isWeb
    ? {
        tabIndex: tabIndex ?? (disabled ? -1 : 0),
        onKeyDown: (e: KeyEventLike = {}) => {
          if (!disabled) {
            calendarKeyHandler(onPress)(e);
          }
          onKeyDown?.(e);
        },
      }
    : { accessible: true, hitSlop };

export const CalendarDayCell = ({
  day,
  selected,
  today,
  disabled,
  visible = true,
  dimmed,
  tabIndex,
  onPress,
  onKeyDown,
  selectedBackground,
}: {
  day: Date;
  selected?: boolean;
  today?: boolean;
  disabled?: boolean;
  visible?: boolean;
  dimmed?: boolean;
  tabIndex?: number;
  onPress: () => void;
  onKeyDown?: (e: KeyEventLike) => void;
  selectedBackground?: string;
}) => {
  const { knobProps } = useCalendarKnobs();
  const accentText = useAccentOnSurface();
  const { px, hitSlop, box } = splitNestedControl(knobProps.nestedControl);

  if (!visible) {
    return (
      <View
        width={px}
        height={px}
      />
    );
  }

  const flags = { selected, today, disabled, dimmed };

  return (
    <View
      {...box}
      {...dayCellRadius(knobProps)}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View is the cross-platform primitive (no native <button> on RN); role supplies the accessibility semantics
      role="button"
      aria-label={String(day.getDate())}
      {...dayCellA11yProps(flags)}
      alignItems="center"
      justifyContent="center"
      onPress={() => {
        if (!disabled) {
          onPress();
        }
      }}
      {...dayCellSurfaceProps(flags, selectedBackground, accentText)}
      zIndex={1}
      outlineWidth={0}
      focusStyle={{ outlineWidth: 0 }}
      focusVisibleStyle={ensureFocusVisibleRing({ outlineOffset: -2 })}
      data-nested-px={px}
      data-calendar-day={`${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`}
      {...dayCellPlatformProps({ disabled, tabIndex, hitSlop, onPress, onKeyDown })}>
      <Text
        {...knobProps.label}
        {...knobProps.textWeight}
        fontWeight={selected ? 'bold' : knobProps.textWeight.fontWeight}
        color={selected ? undefined : unselectedTextColor(accentText, today)}>
        {day.getDate()}
      </Text>
    </View>
  );
};

// ---------------------------------------------------------------------------
// WeekView — weekday header row
// ---------------------------------------------------------------------------

export const WeekView = () => {
  const { knobProps } = useCalendarKnobs();
  const { px } = knobProps.nestedControl;
  return (
    <View
      flexDirection="row"
      width={px * 7}
      alignSelf="center">
      {weekdays.map((day) => (
        <Text
          key={day}
          width={px}
          textAlign="center"
          color={formCommonColors.muted}
          {...knobProps.label}
          {...knobProps.textWeight}>
          {t(day)}
        </Text>
      ))}
    </View>
  );
};

interface CalendarDaysProps {
  calendarData: CalendarData;
  minDate?: Date;
  maxDate?: Date;
  isSelected: (day: Date) => boolean;
  onSelect: (day: Date) => void;
  selectedBackground?: string;
  skipEmptyWeeks?: boolean;
  rangeStripe?: (day: Date) => ReactNode;
  onToday?: () => void;
  /** Multiple-mode is at `limit`; unselected cells look unavailable. */
  selectionCapped?: boolean;
}

const isBeforeMin = (day: Date, minDate?: Date): boolean => minDate != null && day < minDate;
const isAfterMax = (day: Date, maxDate?: Date): boolean => maxDate != null && day > maxDate;
const dayKey = (day: Date): string => `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;

/** Web only: move DOM focus to the day cell once it has re-rendered with the roving tabIndex. */
const focusDayCell = (day: Date): void => {
  if (!isWeb) {
    return;
  }
  const key = dayKey(day);
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(`[data-calendar-day="${key}"]`)?.focus();
  });
};

type DayCellInput = Pick<
  CalendarDaysProps,
  'calendarData' | 'minDate' | 'maxDate' | 'isSelected' | 'onSelect' | 'selectedBackground' | 'selectionCapped'
> & {
  day: Date;
  focusedDay: Date | null;
  moveFocus: (from: Date, delta: number) => void;
};

const CalendarGridDay = ({
  day,
  calendarData,
  minDate,
  maxDate,
  isSelected,
  onSelect,
  selectedBackground,
  selectionCapped,
  focusedDay,
  moveFocus,
}: DayCellInput) => {
  const isCurrentMonth = day.getMonth() === calendarData.month;
  const isOutOfRange = isBeforeMin(day, minDate) || isAfterMax(day, maxDate);
  const isDisabled = isOutOfRange || (!!selectionCapped && !isSelected(day));
  return (
    <CalendarDayCell
      day={day}
      selected={isCurrentMonth && isSelected(day)}
      today={isSameDay(calendarData.today, day)}
      disabled={isDisabled}
      visible
      dimmed={!isCurrentMonth}
      tabIndex={isSameDay(focusedDay, day) ? 0 : -1}
      onPress={() => {
        onSelect(day);
      }}
      onKeyDown={(e) => {
        const delta = arrowKeyDelta(e.key);
        if (delta === 0) {
          return;
        }
        e.preventDefault?.();
        moveFocus(day, delta);
      }}
      selectedBackground={selectedBackground}
    />
  );
};

const CalendarGridWeek = ({
  week,
  rangeStripe,
  ...dayProps
}: Omit<DayCellInput, 'day'> & { week: Date[]; rangeStripe?: (day: Date) => ReactNode }) => (
  <CalendarWeekRow>
    {week.map((day) => {
      const cell = (
        <CalendarGridDay
          day={day}
          {...dayProps}
        />
      );
      if (!rangeStripe) {
        return <View key={day.toISOString()}>{cell}</View>;
      }
      return (
        <CalendarDaySlot key={day.toISOString()}>
          {rangeStripe(day)}
          {cell}
        </CalendarDaySlot>
      );
    })}
  </CalendarWeekRow>
);

export const CalendarDays = (props: CalendarDaysProps) => {
  const {
    calendarData,
    minDate,
    maxDate,
    isSelected,
    onSelect,
    selectedBackground,
    skipEmptyWeeks,
    rangeStripe,
    onToday,
    selectionCapped,
  } = props;
  const { knobProps } = useCalendarKnobs();
  const { animation, animationKey } = useDateAnimation(`${calendarData.year}-${calendarData.month}`);
  const weeks = toWeeks(calendarData.days);
  const { px } = knobProps.nestedControl;

  const pickFocusDay = () => {
    const inMonth = (day: Date) => day.getMonth() === calendarData.month;
    const selected = calendarData.days.find((day) => inMonth(day) && isSelected(day));
    const today = calendarData.days.find((day) => inMonth(day) && isSameDay(calendarData.today, day));
    return selected ?? today ?? calendarData.days.find(inMonth) ?? null;
  };
  const [focusedDay, setFocusedDay] = useState<Date | null>(pickFocusDay);
  // Re-seed the roving focus target when the displayed month changes.
  const monthKey = `${calendarData.year}-${calendarData.month}`;
  const [seededMonthKey, setSeededMonthKey] = useState(monthKey);
  if (seededMonthKey !== monthKey) {
    setSeededMonthKey(monthKey);
    setFocusedDay(pickFocusDay());
  }

  const moveFocus = useCallback(
    (from: Date, delta: number) => {
      const idx = calendarData.days.findIndex((day) => isSameDay(day, from));
      const next: Date | undefined = calendarData.days[idx + delta];
      if (next !== undefined) {
        setFocusedDay(next);
        focusDayCell(next);
      }
    },
    [calendarData.days],
  );

  const todayOutOfRange = isBeforeMin(calendarData.today, minDate) || isAfterMax(calendarData.today, maxDate);

  return (
    <AnimatePresence key={animationKey}>
      <View
        transition={knobProps.transition}
        {...animation}
        alignSelf="center"
        gap="$1"
        width={px * 7}
        role="grid"
        aria-label={t('Calendar')}>
        <WeekView />
        {weeks.map((week) => {
          const hasCurrentMonthDay = week.some((d) => d.getMonth() === calendarData.month);
          if (skipEmptyWeeks && !hasCurrentMonthDay) {
            return (
              <View
                key={week[0].toISOString()}
                height="$3"
              />
            );
          }
          return (
            <CalendarGridWeek
              key={week[0].toISOString()}
              week={week}
              calendarData={calendarData}
              minDate={minDate}
              maxDate={maxDate}
              isSelected={isSelected}
              onSelect={onSelect}
              selectedBackground={selectedBackground}
              selectionCapped={selectionCapped}
              focusedDay={focusedDay}
              moveFocus={moveFocus}
              rangeStripe={rangeStripe}
            />
          );
        })}
        {onToday ? (
          <CalendarTextButton
            onPress={() => {
              if (!todayOutOfRange) {
                onToday();
              }
            }}>
            <Text
              {...knobProps.label}
              {...knobProps.textWeight}
              color={todayOutOfRange ? formCommonColors.muted : formCommonColors.text}
              opacity={todayOutOfRange ? 0.5 : 1}>
              {t('Today')}
            </Text>
          </CalendarTextButton>
        ) : null}
      </View>
    </AnimatePresence>
  );
};

// ---------------------------------------------------------------------------
// CalendarHeader — clickable year + month with nav arrows
// ---------------------------------------------------------------------------

interface CalendarHeaderProps {
  year: number;
  monthName: string;
  onPrevMonth?: () => void;
  onNextMonth?: () => void;
  onYearPress: () => void;
  onMonthPress: () => void;
  showPrev?: boolean;
  showNext?: boolean;
}

export const CalendarHeader = ({
  year,
  monthName,
  onPrevMonth,
  onNextMonth,
  onYearPress,
  onMonthPress,
  showPrev = true,
  showNext = true,
}: CalendarHeaderProps) => {
  const { knobProps } = useCalendarKnobs();
  const glyphColor = useGlyphColor();
  const { px } = knobProps.nestedControl;
  return (
    <View
      flexDirection="row"
      width={px * 7}
      alignSelf="center"
      alignItems="center"
      justifyContent="space-between">
      {showPrev && onPrevMonth ? (
        <CalendarChromeButton
          onPress={onPrevMonth}
          label={t('Previous month')}>
          <CaretLeftIcon
            size={knobProps.controlIcon.width}
            color={glyphColor}
          />
        </CalendarChromeButton>
      ) : (
        <View
          width={px}
          height={px}
        />
      )}

      <View
        flexDirection="row"
        alignItems="center"
        {...knobProps.gap}>
        <CalendarTextButton onPress={onMonthPress}>
          <Text
            color="$color"
            {...knobProps.label}
            {...knobProps.textWeight}
            fontWeight="600">
            {monthName}
          </Text>
        </CalendarTextButton>
        <CalendarTextButton onPress={onYearPress}>
          <Text
            color={formCommonColors.muted}
            {...knobProps.label}
            {...knobProps.textWeight}>
            {year}
          </Text>
        </CalendarTextButton>
      </View>

      {showNext && onNextMonth ? (
        <CalendarChromeButton
          onPress={onNextMonth}
          label={t('Next month')}>
          <CaretRightIcon
            size={knobProps.controlIcon.width}
            color={glyphColor}
          />
        </CalendarChromeButton>
      ) : (
        <View
          width={px}
          height={px}
        />
      )}
    </View>
  );
};

// ---------------------------------------------------------------------------
// MonthGrid — 4x3 month selector
// ---------------------------------------------------------------------------

interface MonthGridProps {
  currentYear: number;
  selectedMonth: number;
  onSelectMonth: (month: number) => void;
}

export const MonthGrid = ({ currentYear, selectedMonth, onSelectMonth }: MonthGridProps) => {
  const { knobProps } = useCalendarKnobs();
  const { animation, animationKey } = useDateAnimation(currentYear);
  const { px, hitSlop, box } = splitNestedControl(knobProps.nestedControl);
  const cellW = (px * 7) / 3;

  return (
    <AnimatePresence key={animationKey}>
      <View
        {...animation}
        transition={knobProps.transition}
        flexDirection="row"
        flexWrap="wrap"
        width={px * 7}
        alignSelf="center">
        {months.map((name, index) => {
          const isSelected = selectedMonth === index;
          return (
            <View
              key={name}
              {...box}
              width={cellW}
              maxWidth={cellW}
              minWidth={cellW}
              height={px}
              minHeight={px}
              maxHeight={px}
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View is the cross-platform primitive (no native <button> on RN); role supplies the accessibility semantics
              role="button"
              aria-pressed={isSelected ? true : undefined}
              cursor="pointer"
              alignItems="center"
              justifyContent="center"
              theme={isSelected ? 'accent' : undefined}
              backgroundColor={isSelected ? BACKGROUND_TOKEN : TRANSPARENT}
              onPress={() => {
                onSelectMonth(index);
              }}
              outlineWidth={0}
              focusStyle={{ outlineWidth: 0 }}
              focusVisibleStyle={ensureFocusVisibleRing({ outlineOffset: -2 })}
              data-nested-px={px}
              {...(isWeb ? {} : { hitSlop })}
              {...(isWeb
                ? {
                    tabIndex: 0,
                    onKeyDown: calendarKeyHandler(() => {
                      onSelectMonth(index);
                    }),
                  }
                : { accessible: true })}>
              <Text
                {...knobProps.label}
                color={isSelected ? '$color' : formCommonColors.text}
                fontWeight={isSelected ? 'bold' : '400'}>
                {t(name.slice(0, 3))}
              </Text>
            </View>
          );
        })}
      </View>
    </AnimatePresence>
  );
};

// ---------------------------------------------------------------------------
// YearGrid — paginated year selector with range slider
// ---------------------------------------------------------------------------

interface YearGridProps {
  yearPageStart: number;
  selectedYear: number;
  onSelectYear: (year: number) => void;
  onPrevPage: () => void;
  onNextPage: () => void;
}

export const YearGrid = ({ yearPageStart, selectedYear, onSelectYear, onPrevPage, onNextPage }: YearGridProps) => {
  const { knobProps } = useCalendarKnobs();
  const glyphColor = useGlyphColor();
  const { px, hitSlop, box } = splitNestedControl(knobProps.nestedControl);
  const cellW = (px * 7) / 3;
  const years = useMemo(() => Array.from({ length: yearPageSize }, (_, i) => yearPageStart + i), [yearPageStart]);

  const { animation, animationKey } = useDateAnimation(yearPageStart);

  return (
    <View
      width={px * 7}
      alignSelf="center"
      {...knobProps.gap}>
      <View
        flexDirection="row"
        width={px * 7}
        alignItems="center"
        justifyContent="space-between">
        <CalendarChromeButton
          onPress={onPrevPage}
          label={t('Previous years')}>
          <CaretLeftIcon
            size={knobProps.controlIcon.width}
            color={glyphColor}
          />
        </CalendarChromeButton>
        <Text
          {...knobProps.label}
          {...knobProps.textWeight}>
          {years[0]} – {years.at(-1)}
        </Text>
        <CalendarChromeButton
          onPress={onNextPage}
          label={t('Next years')}>
          <CaretRightIcon
            size={knobProps.controlIcon.width}
            color={glyphColor}
          />
        </CalendarChromeButton>
      </View>

      <AnimatePresence key={animationKey}>
        <View
          {...animation}
          transition={knobProps.transition}
          flexDirection="row"
          flexWrap="wrap"
          width={px * 7}>
          {years.map((year) => {
            const isSelected = year === selectedYear;
            return (
              <View
                key={year}
                {...box}
                width={cellW}
                maxWidth={cellW}
                minWidth={cellW}
                height={px}
                minHeight={px}
                maxHeight={px}
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View is the cross-platform primitive (no native <button> on RN); role supplies the accessibility semantics
                role="button"
                aria-pressed={isSelected ? true : undefined}
                cursor="pointer"
                alignItems="center"
                justifyContent="center"
                theme={isSelected ? 'accent' : undefined}
                backgroundColor={isSelected ? BACKGROUND_TOKEN : TRANSPARENT}
                onPress={() => {
                  onSelectYear(year);
                }}
                outlineWidth={0}
                focusStyle={{ outlineWidth: 0 }}
                focusVisibleStyle={ensureFocusVisibleRing({ outlineOffset: -2 })}
                data-nested-px={px}
                {...(isWeb ? {} : { hitSlop })}
                {...(isWeb
                  ? {
                      tabIndex: 0,
                      onKeyDown: calendarKeyHandler(() => {
                        onSelectYear(year);
                      }),
                    }
                  : { accessible: true })}>
                <Text
                  {...knobProps.label}
                  color={isSelected ? '$color' : formCommonColors.text}
                  fontWeight={isSelected ? 'bold' : '400'}>
                  {year}
                </Text>
              </View>
            );
          })}
        </View>
      </AnimatePresence>
    </View>
  );
};

// ---------------------------------------------------------------------------
// DatePickerInputTrigger — compound input with calendar/clear icon
// ---------------------------------------------------------------------------

interface DatePickerInputTriggerProps {
  value: string;
  placeholder: string;
  disabled?: boolean;
  open?: boolean;
  onReset: () => void;
  onButtonPress: () => void;
  error?: boolean;
  id?: string;
  /** Empty-state glyph. Datetime uses calendar; TimePicker uses clock. */
  glyph?: 'calendar' | 'clock';
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-required'?: boolean;
  'aria-invalid'?: boolean;
}

export const DatePickerClearButton = ({
  onReset,
  disabled,
  label,
}: {
  onReset: () => void;
  disabled?: boolean;
  label?: string;
}) => (
  <InputParts.Button
    {...floatingPanelActionProps}
    data-testid="date-picker-clear"
    aria-label={label ?? t('Clear date')}
    disabled={disabled}
    onPress={(e) => {
      e.stopPropagation();
      onReset();
    }}>
    <InputParts.Icon>
      <XIcon />
    </InputParts.Icon>
  </InputParts.Button>
);

type TriggerAriaProps = Pick<
  DatePickerInputTriggerProps,
  'aria-label' | 'aria-labelledby' | 'aria-describedby' | 'aria-required' | 'aria-invalid'
>;

/** Web: combobox semantics + keyboard handling; native: flex sizing for the row child. */
const triggerPlatformProps = (
  aria: TriggerAriaProps,
  { disabled, open, onKeyDown }: { disabled?: boolean; open?: boolean; onKeyDown: (e: TriggerKeyEvent) => void },
) =>
  isWeb
    ? {
        role: 'combobox' as const,
        'aria-haspopup': 'dialog',
        'aria-expanded': !!open,
        ...aria,
        tabIndex: disabled ? -1 : 0,
        onKeyDown,
      }
    : { flex: 1, minWidth: 0 };

type TriggerKeyEvent = PanelActionEvent & KeyEventLike & { code?: string };

export const DatePickerInputTrigger = (props: DatePickerInputTriggerProps) => {
  const {
    value,
    onButtonPress,
    onReset,
    disabled,
    placeholder,
    error,
    id,
    open,
    glyph = 'calendar',
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
    'aria-describedby': ariaDescribedBy,
    'aria-required': ariaRequired,
    'aria-invalid': ariaInvalid,
  } = props;
  const handleTriggerKey = (e: TriggerKeyEvent = {}) => {
    if (disabled || isNestedPanelAction(e)) {
      return;
    }
    dispatchTriggerKey(e, Boolean(value), { open: onButtonPress, reset: onReset });
  };

  const Glyph = glyph === 'clock' ? ClockIcon : CalendarBlankIcon;

  return (
    // The disabled Box below is pointerEvents-none, so the cursor
    // affordance must ride this wrapper — the fragment's not-allowed never
    // reaches the pointer otherwise (the wrapper kept advertising
    // "pointer" on a disabled field).
    <View
      flexDirection="row"
      alignItems="center"
      width="100%"
      cursor={disabled ? 'not-allowed' : 'pointer'}
      // Native parents own the tap; expanded field paint must not consume it.
      pointerEvents={isWeb ? undefined : POINTER_NONE}>
      <InputParts.Box
        theme={error ? 'error' : undefined}
        // Elevation is an overlay recipe: it belongs on the open panel, never
        // on the closed text-field trigger.
        elevation={undefined}
        data-testid="date-picker-trigger"
        id={id}
        onPress={isWeb && !disabled ? onButtonPress : undefined}
        {...(disabled ? { opacity: 0.5, pointerEvents: POINTER_NONE } : undefined)}
        // Native: Yoga has no intrinsic TextInput width to size this row child.
        {...triggerPlatformProps(
          {
            'aria-label': ariaLabel,
            'aria-labelledby': ariaLabelledBy,
            'aria-describedby': ariaDescribedBy,
            'aria-required': ariaRequired,
            'aria-invalid': ariaInvalid,
          },
          { disabled, open, onKeyDown: handleTriggerKey },
        )}>
        <InputParts.Section data-testid="date-picker-glyph">
          <InputParts.Icon
            adornment="leading"
            color={formCommonColors.muted}>
            <Glyph />
          </InputParts.Icon>
        </InputParts.Section>
        <InputParts.Section>
          <InputParts.Area
            readOnly
            pointerEvents="none"
            tabIndex={-1}
            value={value}
            placeholder={placeholder}
            disabled={disabled}
            color={formCommonColors.text}
            placeholderTextColor={formCommonColors.muted}
          />
        </InputParts.Section>
        {value && isWeb ? (
          <InputParts.Section>
            <DatePickerClearButton
              onReset={onReset}
              disabled={disabled}
            />
          </InputParts.Section>
        ) : null}
      </InputParts.Box>
    </View>
  );
};

// ---------------------------------------------------------------------------
// DatePickerPopoverShell — FloatingPanel (sheet below OVERLAY_BREAKPOINT)
// ---------------------------------------------------------------------------

interface DatePickerPopoverShellProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactNode;
  triggerEnd?: ReactNode;
  children: ReactNode;
  disabled?: boolean;
  popoverRef?: RefObject<unknown>;
  /** Native trigger announcement (name / current value / hint) — see FloatingPanel. */
  triggerA11y?: { label?: string; value?: string; hint?: string };
  /** When set, native hosts render Clear outside the pointerEvents-none trigger. */
  clearValue?: string;
  onClear?: () => void;
}

export const DatePickerPopoverShell = ({
  open,
  onOpenChange,
  trigger,
  triggerEnd,
  children,
  disabled,
  triggerA11y,
  clearValue,
  onClear,
}: DatePickerPopoverShellProps) => {
  const hasClearValue = clearValue !== undefined && clearValue !== '';
  const nativeClear =
    !isWeb && hasClearValue && onClear ? (
      <DatePickerClearButton
        onReset={onClear}
        disabled={disabled}
      />
    ) : undefined;
  return (
    <FloatingPanel
      open={open}
      onOpenChange={onOpenChange}
      trigger={trigger}
      triggerEnd={triggerEnd ?? nativeClear}
      disabled={disabled}
      sizing="grow"
      contentPadding="none"
      compact
      widthMode="fit-content"
      triggerA11y={triggerA11y}>
      {children}
    </FloatingPanel>
  );
};

// ---------------------------------------------------------------------------
// CalendarViewSwitcher — orchestrates day/month/year view modes
// ---------------------------------------------------------------------------

interface CalendarViewSwitcherProps {
  calendarData: CalendarData;
  displayDate: Date;
  onSetDisplayDate: (date: Date) => void;
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  yearPageStart: number;
  setYearPageStart: (fn: (s: number) => number) => void;
  children: ReactNode;
}

export const CalendarViewSwitcher = ({
  calendarData,
  displayDate,
  onSetDisplayDate,
  viewMode,
  setViewMode,
  yearPageStart,
  setYearPageStart,
  children,
}: CalendarViewSwitcherProps) => {
  const { knobProps } = useCalendarKnobs();
  const handleSelectMonth = useCallback(
    (month: number) => {
      const newDate = new Date(displayDate);
      newDate.setDate(1);
      newDate.setMonth(month);
      onSetDisplayDate(newDate);
      setViewMode('day');
    },
    [displayDate, onSetDisplayDate, setViewMode],
  );

  const handleSelectYear = useCallback(
    (year: number) => {
      const newDate = new Date(displayDate);
      newDate.setDate(1);
      newDate.setFullYear(year);
      onSetDisplayDate(newDate);
      setViewMode('month');
    },
    [displayDate, onSetDisplayDate, setViewMode],
  );

  if (viewMode === 'month') {
    return (
      <CalendarPanelFrame>
        <Text
          alignSelf="center"
          {...knobProps.label}
          {...knobProps.textWeight}>
          Select a month
        </Text>
        <MonthGrid
          currentYear={calendarData.year}
          selectedMonth={calendarData.month}
          onSelectMonth={handleSelectMonth}
        />
      </CalendarPanelFrame>
    );
  }

  if (viewMode === 'year') {
    return (
      <CalendarPanelFrame>
        <YearGrid
          yearPageStart={yearPageStart}
          selectedYear={calendarData.year}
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

  // oxlint-disable-next-line react/jsx-no-useless-fragment -- children is a ReactNode (may be a Promise type); a component must return a JSX element
  return <>{children}</>;
};

// ---------------------------------------------------------------------------
// formatDateDisplay — shared date formatting
// ---------------------------------------------------------------------------

/**
 * Picker display value in the house absolute register:
 * "Jan 15, 2024" — same voice as table date cells and Timeline, with the
 * year always shown because an editing surface is a precision context.
 */
// oxlint-disable-next-line react-doctor/only-export-components -- shared calendar primitives and constants are co-located with the components by design; consumers import both from './parts'
export const formatDateDisplay = (date: Date | null): string => {
  if (!date) {
    return '';
  }
  return formatAbsoluteDate(date, { year: 'always' });
};
