import { formatCalendarDate } from '@repo/theme';

import type { DragHandlerProps } from './drag-handlers';

/**
 * Calendar view type.
 */
export type CalendarViewType = 'month' | 'week' | 'day';

/**
 * A calendar event.
 */
export interface CalendarEvent {
  /** Unique event identifier */
  id: string;
  /** Event title */
  title: string;
  /** Start date/time */
  start: Date;
  /** Optional end date/time */
  end?: Date;
  /** Optional color for the event badge */
  color?: string;
  /** Any additional data */
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- exported event shape: consumers attach their own fields, which only the consumer's renderers read
  [key: string]: unknown;
}

/**
 * New start/end range produced by an event drag-move.
 */
export interface CalendarEventMoveRange {
  start: Date;
  end: Date;
}

/** Draft payload emitted when a drag-to-create editor commits. */
export interface CalendarEventDraft {
  title: string;
  start: Date;
  end: Date;
}

/** Day-grid key ("2026-03-10") — the local calendar day, never a UTC one. */
export const formatDateKey = (date: Date): string => formatCalendarDate(date);

export const isSameDay = (d1: Date, d2: Date): boolean =>
  d1.getFullYear() === d2.getFullYear() && d1.getMonth() === d2.getMonth() && d1.getDate() === d2.getDate();

const MS_PER_DAY = 86_400_000;

/** Local midnight of the day containing `d`. */
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/**
 * Compute the new start/end range for an event dropped on `targetDay`.
 *
 * Shifts the event by whole calendar days: time-of-day of both start and end
 * is preserved, and multi-day events keep their day span. (Across a DST
 * boundary this preserves wall-clock times rather than exact millisecond
 * duration.) Events without an `end` get a zero-duration range
 * (`end` equals `start`).
 */
export const computeEventMoveRange = (event: CalendarEvent, targetDay: Date): CalendarEventMoveRange => {
  // Round: start-of-day deltas are not exact multiples of 24h across DST.
  const dayDelta = Math.round((dayStart(targetDay).getTime() - dayStart(event.start).getTime()) / MS_PER_DAY);
  const shiftDays = (d: Date) =>
    new Date(
      d.getFullYear(),
      d.getMonth(),
      d.getDate() + dayDelta,
      d.getHours(),
      d.getMinutes(),
      d.getSeconds(),
      d.getMilliseconds(),
    );
  const start = shiftDays(event.start);
  const end = event.end ? shiftDays(event.end) : new Date(start);
  return { start, end };
};

/** Window-space rect for a day cell used by native drag hit-testing. */
export interface CalendarDayLayout {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Find the day key whose layout contains `(pageX, pageY)`.
 * Used by native drag (no `document.elementFromPoint`).
 */
export const findDayKeyAtPoint = (
  pageX: number,
  pageY: number,
  layouts: readonly CalendarDayLayout[],
): string | null => {
  // Half-open intervals so shared edges between adjacent cells don't double-hit.
  for (const layout of layouts) {
    if (pageX >= layout.x && pageX < layout.x + layout.width && pageY >= layout.y && pageY < layout.y + layout.height) {
      return layout.key;
    }
  }
  return null;
};

/** Drag handlers an event chip or block spreads on, plus its event marker. */
export interface EventDragProps extends DragHandlerProps {
  'data-calendar-event': string;
}

/** The slice of a pointer event the drag/resize/create sessions read. */
export interface PointerLike {
  button?: number;
  clientX: number;
  clientY: number;
  pointerType?: string;
  currentTarget?: HTMLElement;
  stopPropagation?: () => void;
}

export interface MeasurableDayNode {
  measureInWindow?: (cb: (x: number, y: number, width: number, height: number) => void) => void;
}

const measureEntry = (key: string, node: MeasurableDayNode, layouts: CalendarDayLayout[], settle: () => void) => {
  if (node.measureInWindow === undefined) {
    settle();
    return;
  }
  node.measureInWindow((x, y, width, height) => {
    layouts.push({ key, x, y, width, height });
    settle();
  });
};

export const measureDayLayouts = (
  refs: Map<string, MeasurableDayNode>,
  onMeasured: (layouts: CalendarDayLayout[]) => void,
) => {
  const entries = [...refs.entries()];
  if (entries.length === 0) {
    onMeasured([]);
    return;
  }
  const layouts: CalendarDayLayout[] = [];
  let remaining = entries.length;
  const settle = () => {
    remaining -= 1;
    if (remaining === 0) {
      onMeasured(layouts);
    }
  };
  for (const [key, node] of entries) {
    measureEntry(key, node, layouts, settle);
  }
};

export const dayKeyToDate = (key: string): Date => {
  const [ty, tm, td] = key.split('-').map(Number);
  return new Date(ty, tm - 1, td);
};

export const dateAtMinutes = (day: Date, minutes: number): Date =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes);

export interface SettleGhostState {
  key: number;
  title: string;
  color?: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
}

export const getWeekDays = (date: Date, firstDayOfWeek: 0 | 1): Date[] => {
  const days: Date[] = [];
  const dayOfWeek = date.getDay();
  let startOffset = dayOfWeek - firstDayOfWeek;
  if (startOffset < 0) {
    startOffset += 7;
  }

  const startDate = new Date(date);
  startDate.setDate(date.getDate() - startOffset);

  for (let i = 0; i < 7; i += 1) {
    const day = new Date(startDate);
    day.setDate(startDate.getDate() + i);
    days.push(day);
  }
  return days;
};

export interface DragGhostState {
  event: CalendarEvent;
  x: number;
  y: number;
}

export interface SlotTargetState {
  dayKey: string;
  startMin: number;
  durationMin: number;
}

export interface ResizePreviewState {
  id: string;
  start: Date;
  end: Date;
}

/** A day-scoped time range: the drag-to-create sketch and the editor both use it. */
export interface DayRangeState {
  dayKey: string;
  start: Date;
  end: Date;
}

/** Primary-button presses only; touch/pen report no button. */
export const isPrimaryButton = (e: PointerLike): boolean => e.button === undefined || e.button === 0;

/** Where a native responder event landed, or undefined when it carries no page coordinates. */
export const nativePagePoint = (e: {
  nativeEvent?: { pageX?: number; pageY?: number };
}): { x: number; y: number } | undefined => {
  const { pageX, pageY } = e.nativeEvent ?? {};
  return pageX === undefined || pageY === undefined ? undefined : { x: pageX, y: pageY };
};

export const getMonthDays = (date: Date, firstDayOfWeek: 0 | 1): Date[] => {
  const year = date.getFullYear();
  const month = date.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  let startOffset = firstDay.getDay() - firstDayOfWeek;
  if (startOffset < 0) {
    startOffset += 7;
  }

  const totalDays = startOffset + lastDay.getDate();
  const totalRows = Math.ceil(totalDays / 7);
  const totalCells = totalRows * 7;

  const days: Date[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    days.push(new Date(year, month, 1 - startOffset + i));
  }
  return days;
};

/** The page point of a responder event; a partial coordinate reads as the origin. */
export const nativePagePointOrOrigin = (e: Parameters<typeof nativePagePoint>[0]): { x: number; y: number } =>
  nativePagePoint(e) ?? { x: 0, y: 0 };
