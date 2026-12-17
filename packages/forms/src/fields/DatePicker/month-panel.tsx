import { useResolvedKnobs } from '@repo/theme';
import { useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useMedia } from 'tamagui';

import {
  CalendarDays,
  CalendarHeader,
  CalendarPanelFrame,
  CalendarViewSwitcher,
  isSameDay,
  useCalendarData,
  yearPageSize,
} from './parts';
import type { CalendarData, ViewMode } from './parts';

interface MonthPanelProps {
  displayDate: Date;
  onSetDisplayDate: (date: Date) => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  showPrev?: boolean;
  showNext?: boolean;
  /** Renders the day grid for the month being shown. */
  children: (calendarData: CalendarData) => ReactNode;
}

/** One month panel: the day / month / year view switcher around a header and the caller's day grid. */
export const MonthPanel = ({
  displayDate,
  onSetDisplayDate,
  onPrevMonth,
  onNextMonth,
  showPrev,
  showNext,
  children,
}: MonthPanelProps) => {
  const [viewMode, setViewMode] = useState<ViewMode>('day');
  const calendarData = useCalendarData(displayDate);
  const [yearPageStart, setYearPageStart] = useState(() => calendarData.year - (calendarData.year % yearPageSize));

  return (
    <CalendarViewSwitcher
      calendarData={calendarData}
      displayDate={displayDate}
      onSetDisplayDate={onSetDisplayDate}
      viewMode={viewMode}
      setViewMode={setViewMode}
      yearPageStart={yearPageStart}
      setYearPageStart={setYearPageStart}>
      <CalendarPanelFrame>
        <CalendarHeader
          year={calendarData.year}
          monthName={calendarData.monthName}
          onPrevMonth={onPrevMonth}
          onNextMonth={onNextMonth}
          showPrev={showPrev}
          showNext={showNext}
          onYearPress={() => {
            setYearPageStart(calendarData.year - (calendarData.year % yearPageSize));
            setViewMode('year');
          }}
          onMonthPress={() => {
            setViewMode('month');
          }}
        />
        {children(calendarData)}
      </CalendarPanelFrame>
    </CalendarViewSwitcher>
  );
};

/** Navigation helpers for two side-by-side month panels (the left panel shows the previous month). */
export const useDualMonthNav = ({
  displayDate,
  setDisplayDate,
  navigateMonth,
}: {
  displayDate: Date;
  setDisplayDate: (date: Date) => void;
  navigateMonth: (direction: 'prev' | 'next') => void;
}) => {
  const prevMonthDate = useMemo(() => {
    const date = new Date(displayDate);
    date.setDate(1);
    date.setMonth(date.getMonth() - 1);
    return date;
  }, [displayDate]);

  const handleNavigate = useCallback(
    (months: number) => {
      navigateMonth(months < 0 ? 'prev' : 'next');
    },
    [navigateMonth],
  );

  const handleSetDisplayForPrev = useCallback(
    (date: Date) => {
      const next = new Date(date);
      next.setDate(1);
      next.setMonth(next.getMonth() + 1);
      setDisplayDate(next);
    },
    [setDisplayDate],
  );

  return { prevMonthDate, handleNavigate, handleSetDisplayForPrev };
};

type DualMonthNavArgs = Parameters<typeof useDualMonthNav>[0];

/** Dual-month navigation plus the knobs and breakpoint the dual-calendar bodies lay out with. */
export const useDualCalendarLayout = (nav: DualMonthNavArgs) => {
  const { knobProps } = useResolvedKnobs();
  // v5 `sm` = minWidth 640 (`gtSm` died with the v5 media map):
  // dual-calendar layout exactly when the panel floats (OVERLAY_BREAKPOINT).
  const { sm: fullWidthMode } = useMedia();
  return { knobProps, fullWidthMode, ...useDualMonthNav(nav) };
};

interface SingleDayGridProps {
  calendarData: CalendarData;
  selectedDate: Date | null;
  onSelectDate: (date: Date) => void;
  minDate?: Date;
  maxDate?: Date;
}

/** Day cells for a single-date selection. */
export const SingleDayGrid = ({ calendarData, selectedDate, onSelectDate, minDate, maxDate }: SingleDayGridProps) => (
  <CalendarDays
    calendarData={calendarData}
    minDate={minDate}
    maxDate={maxDate}
    isSelected={(day) => isSameDay(selectedDate, day)}
    onSelect={onSelectDate}
    onToday={() => {
      onSelectDate(new Date());
    }}
  />
);
