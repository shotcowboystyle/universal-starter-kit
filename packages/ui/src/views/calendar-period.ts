import { formatDateKey, getWeekDays } from './calendar-shared';
import type { CalendarViewType } from './calendar-shared';
import { monthNames, weekdayNames } from './calendar-style';

const addMonths = (date: Date, delta: number): Date => {
  const next = new Date(date);
  next.setDate(1);
  next.setMonth(next.getMonth() + delta);
  const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(date.getDate(), lastDay));
  return next;
};

const DAYS_PER_STEP: Record<Exclude<CalendarViewType, 'month'>, number> = { week: 7, day: 1 };

/** The date `direction` (-1 / +1) periods away: a month, a week or a day, per view. */
export const shiftPeriod = (date: Date, view: CalendarViewType, direction: -1 | 1): Date => {
  if (view === 'month') {
    return addMonths(date, direction);
  }
  const next = new Date(date);
  next.setDate(date.getDate() + direction * DAYS_PER_STEP[view]);
  return next;
};

/** Stable identity of the visible period; changes exactly when the body should slide. */
export const periodKeyFor = (view: CalendarViewType, currentDate: Date, firstDayOfWeek: 0 | 1): string => {
  if (view === 'month') {
    return `${currentDate.getFullYear()}-${currentDate.getMonth()}`;
  }
  return view === 'week' ? formatDateKey(getWeekDays(currentDate, firstDayOfWeek)[0]) : formatDateKey(currentDate);
};

const weekTitle = (currentDate: Date, firstDayOfWeek: 0 | 1): string => {
  const days = getWeekDays(currentDate, firstDayOfWeek);
  const { 0: start, 6: end } = days;
  const from = `${monthNames[start.getMonth()]} ${start.getDate()}`;
  if (start.getMonth() === end.getMonth()) {
    return `${from} - ${end.getDate()}, ${start.getFullYear()}`;
  }
  return `${from} - ${monthNames[end.getMonth()]} ${end.getDate()}, ${end.getFullYear()}`;
};

/** Header title for the visible period. */
export const periodTitle = (view: CalendarViewType, currentDate: Date, firstDayOfWeek: 0 | 1): string => {
  if (view === 'month') {
    return `${monthNames[currentDate.getMonth()]} ${currentDate.getFullYear()}`;
  }
  if (view === 'week') {
    return weekTitle(currentDate, firstDayOfWeek);
  }
  return `${weekdayNames[currentDate.getDay()]}, ${monthNames[currentDate.getMonth()]} ${currentDate.getDate()}, ${currentDate.getFullYear()}`;
};

/** Slide variant for a period switch: forward, backward or a plain fade when the direction is unknown. */
export const slideVariant = (physicalDir: number, forward: string, backward: string): string => {
  if (physicalDir > 0) {
    return forward;
  }
  return physicalDir < 0 ? backward : 'fade';
};
