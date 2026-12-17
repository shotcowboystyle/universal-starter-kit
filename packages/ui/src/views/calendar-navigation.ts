import { useCallback, useMemo, useRef, useState } from 'react';

import { periodKeyFor, periodTitle, shiftPeriod } from './calendar-period';
import type { CalendarViewType } from './calendar-shared';

interface CalendarNavigationOptions {
  initialDate: Date | undefined;
  initialView: CalendarViewType;
  firstDayOfWeek: 0 | 1;
}

/**
 * The visible period: current date and view, prev/next/today/view-switch
 * actions, and the title and motion key derived from them. The direction of
 * the last navigation lives in a ref so the slide transition reads it
 * without causing its own render.
 */
export const useCalendarNavigation = ({ initialDate, initialView, firstDayOfWeek }: CalendarNavigationOptions) => {
  // oxlint-disable-next-line react/purity -- the initial anchor date is the current date by design
  const [currentDate, setCurrentDate] = useState<Date>(initialDate ?? new Date());
  const [view, setView] = useState<CalendarViewType>(initialView);
  const navDirectionRef = useRef(0);
  const hasNavigatedRef = useRef(false);

  const navigate = useCallback((direction: -1 | 0 | 1, update: () => void) => {
    navDirectionRef.current = direction;
    hasNavigatedRef.current = true;
    update();
  }, []);

  const goToPrevious = useCallback(() => {
    navigate(-1, () => {
      setCurrentDate((prev) => shiftPeriod(prev, view, -1));
    });
  }, [navigate, view]);

  const goToNext = useCallback(() => {
    navigate(1, () => {
      setCurrentDate((prev) => shiftPeriod(prev, view, 1));
    });
  }, [navigate, view]);

  const goToToday = useCallback(() => {
    navigate(0, () => {
      setCurrentDate(new Date());
    });
  }, [navigate]);

  const changeView = useCallback(
    (next: CalendarViewType) => {
      navigate(0, () => {
        setView(next);
      });
    },
    [navigate],
  );

  const displayTitle = useMemo(
    () => periodTitle(view, currentDate, firstDayOfWeek),
    [currentDate, view, firstDayOfWeek],
  );
  const motionKey = `${view}:${periodKeyFor(view, currentDate, firstDayOfWeek)}`;

  return {
    currentDate,
    setCurrentDate,
    view,
    navDirectionRef,
    hasNavigatedRef,
    goToPrevious,
    goToNext,
    goToToday,
    changeView,
    displayTitle,
    motionKey,
  };
};
