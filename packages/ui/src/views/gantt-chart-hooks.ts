import { formatMonthYear } from '@repo/theme';
import type { KnobProps } from '@repo/theme';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ScrollViewRef } from 'tamagui';

import type { ViewLayoutEvent } from '../shared/layout-event';

import { resolveDensity, usePinnedAxisScroll } from './canvas-shared';
import {
  addDays,
  computeGanttRange,
  dateLineX,
  dateToX,
  dayDiff,
  formatRangeLabel,
  generateTicks,
  openSpanExtents,
  rangeDays,
  scrollAnchorX,
  startOfDay,
  todayLineX,
} from './gantt-math';
import type { GanttOpenSpan, GanttRange, GanttSpan, GanttZoom } from './gantt-math';
import { resolveSpans } from './gantt-types';
import type { GanttTask } from './gantt-types';

/** Geometry per size-knob step: `$3` compact, `$5` roomy, anything else default. */
const SIZE_STEPS = {
  '3': { height: 400, rowHeight: 44, axisHeight: 40, pxPerDay: { day: 48, week: 18, month: 6 } },
  '5': { height: 560, rowHeight: 56, axisHeight: 52, pxPerDay: { day: 80, week: 30, month: 10 } },
  default: { height: 480, rowHeight: 48, axisHeight: 46, pxPerDay: { day: 64, week: 24, month: 8 } },
} as const;

const BAR_INSET_DEFAULT = 6;
const barInsetFor = (space: string): number => {
  if (space === 'small') {
    return 4;
  }
  return space === 'large' ? 9 : BAR_INSET_DEFAULT;
};

/** Knob-derived geometry: size/space step the density; the axis is a dual-level (month band + day numbers) header. */
export const ganttMetrics = (knobProps: KnobProps, heightProp: number | undefined, zoom: GanttZoom) => {
  const { step, height, rowHeight } = resolveDensity(SIZE_STEPS, knobProps.sizeToken, heightProp);
  const barInset = barInsetFor(knobProps.space);
  const barHeight = Math.max(10, rowHeight - barInset * 2);
  return {
    height,
    rowHeight,
    axisHeight: step.axisHeight,
    pxPerDay: step.pxPerDay[zoom],
    barInset,
    barHeight,
    // An eternal span is a RAIL, not a bar: half the height, no caps. The
    // shape is the message — a full-width capped bar would put two chosen-
    // looking edges on the chart's own padding.
    railHeight: Math.max(4, Math.round(barHeight / 2)),
  };
};

const isWeekend = (date: Date): boolean => {
  const day = date.getDay();
  return day === 0 || day === 6;
};

/** Month bands for the dual-level axis (upper header). */
const monthBands = (
  range: GanttRange,
  pxPerDay: number,
): { x: number; width: number; label: string; key: string }[] => {
  const total = rangeDays(range);
  const bands: { x: number; width: number; label: string; key: string }[] = [];
  let i = 0;
  while (i < total) {
    const date = addDays(startOfDay(range.start), i);
    const nextMonth = new Date(date.getFullYear(), date.getMonth() + 1, 1);
    const endIdx = Math.min(total, Math.max(i + 1, dayDiff(range.start, nextMonth)));
    bands.push({
      x: i * pxPerDay,
      width: (endIdx - i) * pxPerDay,
      label: formatMonthYear(date),
      key: `${date.getFullYear()}-${date.getMonth()}`,
    });
    i = endIdx;
  }
  return bands;
};

const weekendColumns = (range: GanttRange, pxPerDay: number): { x: number; width: number; key: string }[] => {
  const total = rangeDays(range);
  const cols: { x: number; width: number; key: string }[] = [];
  for (let i = 0; i < total; i += 1) {
    const date = addDays(startOfDay(range.start), i);
    if (!isWeekend(date)) {
      continue;
    }
    cols.push({
      x: i * pxPerDay,
      width: pxPerDay,
      key: date.toISOString(),
    });
  }
  return cols;
};

interface ScaleOptions {
  tasks: GanttTask[];
  zoom: GanttZoom;
  firstDayOfWeek: 0 | 1;
  markerDate: Date | undefined;
  pxPerDay: number;
  showToday: boolean;
}

/** Chart range + axis: the visible window, tick grid, month bands, weekend columns and the today / marker offsets. */
export const useGanttScale = ({ tasks, zoom, firstDayOfWeek, markerDate, pxPerDay, showToday }: ScaleOptions) => {
  // Every span on every row, in one flat list. Open spans contribute only
  // the date they actually name (an eternal one contributes nothing, so it
  // cannot stretch the axis), and the marker joins them so it always has
  // somewhere to land — the same courtesy computeGanttRange pays today.
  const spans = useMemo<GanttSpan[]>(() => {
    const flat: GanttOpenSpan[] = [];
    for (const task of tasks) {
      for (const ref of resolveSpans(task)) {
        flat.push(ref.span);
      }
    }
    if (markerDate !== undefined) {
      flat.push({ start: markerDate, end: markerDate });
    }
    return openSpanExtents(flat);
  }, [tasks, markerDate]);
  const range = useMemo(
    // oxlint-disable-next-line react/purity -- the chart's default window is anchored on the current date by design
    () => computeGanttRange(spans, zoom, new Date(), firstDayOfWeek),
    [spans, zoom, firstDayOfWeek],
  );
  const ticks = useMemo(
    () => generateTicks(range, zoom, pxPerDay, firstDayOfWeek),
    [range, zoom, pxPerDay, firstDayOfWeek],
  );
  const rangeLabel = useMemo(() => formatRangeLabel(range), [range]);
  const months = useMemo(() => monthBands(range, pxPerDay), [range, pxPerDay]);
  const weekends = useMemo(() => weekendColumns(range, pxPerDay), [range, pxPerDay]);

  return {
    range,
    chartWidth: rangeDays(range) * pxPerDay,
    ticks,
    rangeLabel,
    months,
    weekends,
    todayX: showToday ? todayLineX(range, pxPerDay) : null,
    // oxlint-disable-next-line react/purity -- the today column is the current date by design
    todayColX: showToday ? dateToX(startOfDay(new Date()), range.start, pxPerDay) : null,
    markerX: markerDate === undefined ? null : dateLineX(range, pxPerDay, markerDate),
  };
};

interface ScrollOptions {
  range: GanttRange;
  pxPerDay: number;
  labelWidth: number;
  chartWidth: number;
  rtl: boolean;
  zoom: GanttZoom;
  initialDate: Date | undefined;
}

/** Scroll-to-date (mount + Today button) and the pinned-axis sync. */
export const useGanttScroll = ({ range, pxPerDay, labelWidth, chartWidth, rtl, zoom, initialDate }: ScrollOptions) => {
  const hScrollRef = useRef<ScrollViewRef>(null);
  const { axisScrollRef, handleCanvasScroll } = usePinnedAxisScroll();
  const canvasViewportRef = useRef<number | null>(null);
  // Re-anchor in either direction once the canvas viewport has been measured.
  const pendingAnchorRef = useRef<Date | null>(null);

  const scrollToDate = useCallback(
    (date: Date, animated: boolean) => {
      const viewportWidth = canvasViewportRef.current;
      if (viewportWidth === null) {
        pendingAnchorRef.current = date;
      }
      const x = scrollAnchorX(date, range.start, pxPerDay, {
        labelWidth,
        chartWidth,
        viewportWidth,
        rtl,
      });
      hScrollRef.current?.scrollTo?.({ x, animated });
      // Keep the pinned axis strip in step even where programmatic scrolls
      // don't emit onScroll.
      axisScrollRef.current?.scrollTo?.({ x, animated: false });
    },
    [range.start, pxPerDay, labelWidth, rtl, chartWidth, axisScrollRef],
  );
  const scrollToDateRef = useRef(scrollToDate);
  // oxlint-disable-next-line react/refs -- latest-value ref: the mount effect must call the newest scroll anchor without re-running on its identity
  scrollToDateRef.current = scrollToDate;

  useEffect(() => {
    // Land near the interesting period instead of the padded range start.
    scrollToDateRef.current(initialDate ?? new Date(), false);
    // Re-anchor when the scale changes (zoom flip re-lays the whole canvas)
    // or the direction flips (the whole canvas mirrors).
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the effect reads the newest anchor through a ref; zoom/initialDate/rtl are the re-anchor triggers
  }, [zoom, initialDate, rtl]);

  const handleCanvasLayout = useCallback((event: ViewLayoutEvent) => {
    const { width } = event.nativeEvent.layout;
    if (!Number.isFinite(width) || width <= 0) {
      return;
    }
    canvasViewportRef.current = width;
    const pending = pendingAnchorRef.current;
    if (pending) {
      pendingAnchorRef.current = null;
      scrollToDateRef.current(pending, false);
    }
  }, []);

  const handleToday = useCallback(() => {
    scrollToDate(new Date(), true);
  }, [scrollToDate]);

  return { hScrollRef, axisScrollRef, handleCanvasScroll, handleCanvasLayout, handleToday };
};
