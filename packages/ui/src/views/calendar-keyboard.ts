import { ensureKeyboardModalityTracking, formatDayLong, wasKeyboardFocus } from '@repo/theme';
import { useCallback, useEffect, useState } from 'react';
import type { Dispatch, KeyboardEvent, RefObject, SetStateAction } from 'react';

import { formatTimeRangeLabel, moveFocusDate, moveFocusSlot } from './calendar-math';
import type { CalendarRange } from './calendar-math';
import { dateAtMinutes, formatDateKey, getWeekDays, isSameDay } from './calendar-shared';
import type { CalendarEventDraft, CalendarViewType, DayRangeState } from './calendar-shared';

type ArrowKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

const ARROW_KEYS = new Set<string>(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

const isArrowKey = (key: string): key is ArrowKey => ARROW_KEYS.has(key);

const MIRRORED_ARROW: Record<ArrowKey, ArrowKey> = {
  ArrowLeft: 'ArrowRight',
  ArrowRight: 'ArrowLeft',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
};

/** Horizontal arrows follow the VISUAL axis: under RTL the next day sits to the left, so left/right swap. */
const mirrorArrow = (key: ArrowKey, isRTL: boolean): ArrowKey => (isRTL ? MIRRORED_ARROW[key] : key);

const leavesVisiblePeriod = (view: CalendarViewType, next: Date, currentDate: Date, firstDayOfWeek: 0 | 1): boolean => {
  if (view === 'month') {
    return next.getMonth() !== currentDate.getMonth();
  }
  if (view === 'week') {
    return !getWeekDays(currentDate, firstDayOfWeek).map(formatDateKey).includes(formatDateKey(next));
  }
  return !isSameDay(next, currentDate);
};

const focusCellIdFor = (calendarId: string, view: CalendarViewType, focusedDayKey: string | null) => {
  const hasFocus = focusedDayKey !== null && focusedDayKey !== '';
  const cellId = view === 'month' ? `${calendarId}-day-${focusedDayKey}` : `${calendarId}-slot-cursor`;
  return hasFocus ? cellId : undefined;
};

export interface CalendarKeyboardOptions {
  calendarId: string;
  view: CalendarViewType;
  currentDate: Date;
  setCurrentDate: Dispatch<SetStateAction<Date>>;
  firstDayOfWeek: 0 | 1;
  slotMinutes: number;
  isRTL: boolean;
  navDirectionRef: RefObject<number>;
  hasNavigatedRef: RefObject<boolean>;
  /** Period title; announced after user navigation. */
  displayTitle: string;
  /** Latest open-editor state; arrows and Enter belong to the editor while it is open. */
  editorStateRef: { readonly current: DayRangeState | null };
  onDateSelect: ((date: Date) => void) | undefined;
  onEventCreate: ((draft: CalendarEventDraft) => void) | undefined;
  openEditor: (dayKey: string, range: CalendarRange) => void;
}

/**
 * Keyboard focus (Axiom 12): arrows move day/slot focus, Enter opens or
 * creates; the aria-live announcement follows focus and period changes.
 */
export const useCalendarKeyboard = ({
  calendarId,
  view,
  currentDate,
  setCurrentDate,
  firstDayOfWeek,
  slotMinutes,
  isRTL,
  navDirectionRef,
  hasNavigatedRef,
  displayTitle,
  editorStateRef,
  onDateSelect,
  onEventCreate,
  openEditor,
}: CalendarKeyboardOptions) => {
  const [focusedDate, setFocusedDate] = useState<Date | null>(null);
  const [focusedSlotMin, setFocusedSlotMin] = useState(9 * 60);
  const [announcement, setAnnouncement] = useState('');
  if (typeof document !== 'undefined') {
    ensureKeyboardModalityTracking();
  }
  const handleBodyFocus = useCallback(() => {
    if (!wasKeyboardFocus()) {
      return;
    }
    setFocusedDate((prev) => prev ?? currentDate);
  }, [currentDate]);

  // oxlint-disable-next-line react-doctor/no-derived-state-effect -- the announcement also carries focus-move text set by key handlers; it is live-region output, not a pure derivation of the title
  useEffect(() => {
    // aria-live: announce period/view changes only after user navigation.
    if (hasNavigatedRef.current) {
      // oxlint-disable-next-line react-doctor/no-derived-state -- the announcement also carries focus-move text set by key handlers; it is live-region output, not a pure derivation of the title
      setAnnouncement(displayTitle);
    }
  }, [displayTitle, hasNavigatedRef]);

  const focusedDayKey = focusedDate ? formatDateKey(focusedDate) : null;
  const focusCellId = focusCellIdFor(calendarId, view, focusedDayKey);

  const moveSlot = useCallback(
    (base: Date, key: 'ArrowUp' | 'ArrowDown') => {
      const nextMin = moveFocusSlot(focusedSlotMin, key, slotMinutes);
      setFocusedSlotMin(nextMin);
      setAnnouncement(
        `${formatDayLong(base)}, ${formatTimeRangeLabel(
          dateAtMinutes(base, nextMin),
          dateAtMinutes(base, nextMin + slotMinutes),
        )}`,
      );
    },
    [focusedSlotMin, slotMinutes],
  );

  const moveDay = useCallback(
    (base: Date, key: ArrowKey) => {
      // Horizontal arrows follow the VISUAL axis (WAI-ARIA grid pattern):
      // under RTL the next day sits to the LEFT, so swap left/right before
      // the direction-agnostic date math in moveFocusDate.
      const next = moveFocusDate(base, mirrorArrow(key, isRTL), view);
      setFocusedDate(next);
      setAnnouncement(formatDayLong(next));
      // Crossing the visible period navigates it (direction-aware slide).
      if (leavesVisiblePeriod(view, next, currentDate, firstDayOfWeek)) {
        navDirectionRef.current = next.getTime() - base.getTime() > 0 ? 1 : -1;
        hasNavigatedRef.current = true;
        setCurrentDate(next);
      }
    },
    [isRTL, view, currentDate, firstDayOfWeek, navDirectionRef, hasNavigatedRef, setCurrentDate],
  );

  const handleArrow = useCallback(
    (key: ArrowKey) => {
      const base = focusedDate ?? currentDate;
      if (!focusedDate) {
        setFocusedDate(base);
        setAnnouncement(formatDayLong(base));
        return;
      }
      if (view !== 'month' && (key === 'ArrowUp' || key === 'ArrowDown')) {
        moveSlot(base, key);
        return;
      }
      moveDay(base, key);
    },
    [focusedDate, currentDate, view, moveSlot, moveDay],
  );

  const handleEnter = useCallback(
    (date: Date) => {
      if (view === 'month') {
        onDateSelect?.(date);
        return;
      }
      const start = dateAtMinutes(date, focusedSlotMin);
      if (onEventCreate) {
        openEditor(formatDateKey(date), { start, end: dateAtMinutes(date, focusedSlotMin + slotMinutes) });
      } else {
        onDateSelect?.(start);
      }
    },
    [view, focusedSlotMin, slotMinutes, onDateSelect, onEventCreate, openEditor],
  );

  const handleBodyKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (editorStateRef.current) {
        return;
      }
      if (isArrowKey(e.key)) {
        e.preventDefault?.();
        handleArrow(e.key);
        return;
      }
      if (e.key === 'Enter' && focusedDate) {
        e.preventDefault?.();
        handleEnter(focusedDate);
      }
    },
    [editorStateRef, handleArrow, handleEnter, focusedDate],
  );

  return { focusedDayKey, focusedSlotMin, announcement, focusCellId, handleBodyFocus, handleBodyKeyDown };
};
