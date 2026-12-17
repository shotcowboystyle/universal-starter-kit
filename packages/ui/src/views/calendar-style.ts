import { formatTimeOfDay, getMonthNames, getWeekdayNames, hairlineWidth } from '@repo/theme';
import { isWeb } from 'tamagui';

import { componentColors } from '../component-colors';

import { isSameDay } from './calendar-shared';
import type { CalendarEvent } from './calendar-shared';

export const ACCENT_COLOR = '$accentColor';
export const ACCENT_BACKGROUND = '$accentBackground';

export const hairlineEnd = isWeb
  ? {
      borderInlineEndWidth: hairlineWidth,
      borderInlineEndStyle: 'solid' as const,
      className: 'mp-hairline-ie',
    }
  : { borderEndWidth: hairlineWidth };

/**
 * Interior grid-cell separators as OPTICS hairlines (device-pixel rules with
 * the low-DPI fallback classes from the theme's hairline treatment). Edges
 * are LOGICAL: `end` draws the inline-end rule, so interior-only separators
 * stay interior under RTL (no doubled rule against the panel frame).
 */
export const gridCellEdges = (end: boolean, bottom: boolean) => {
  const className = [end && 'mp-hairline-ie', bottom && 'mp-hairline-b'].filter(Boolean).join(' ') || undefined;
  return {
    ...(end ? hairlineEnd : null),
    borderBottomWidth: bottom ? hairlineWidth : 0,
    ...(isWeb && className !== undefined ? { className } : null),
  };
};

/**
 * Readable chip text for an event's fill.
 * White text on mid-tone brand hexes (#10b981, #f59e0b) measures 2-3.7:1 —
 * pick black/white by WCAG relative luminance instead.
 *
 * An event with no color paints `$accentBackground`, and its text is
 * `onAccent`: the fill's readable anchor, which the caller resolves with
 * `useReadableTextOn("$accentBackground")`. `$accentColor` is accent ink for
 * the page, not for the fill; on it the fallback chip measured 1.76:1 in light
 * and 3.84:1 in dark. A token color keeps `$accentColor`.
 *
 * The dark candidate is pure black: the old #1a1a1a candidate was scored
 * against ideal black (L=0) but rendered at L=0.0103, overstating its own
 * contrast — measured 4.11:1 on #8B5CF6 while claiming 4.96 (Axiom 15:
 * foreground on fills is luminance-COMPUTED, and the computation must match
 * the rendered pixels). Black keeps every sanctioned step-9 solid ≥ 4.5:1.
 */
export const eventChipTextColor = (bg?: string, onAccent?: string): string => {
  if (bg === undefined || bg === '') {
    return onAccent ?? ACCENT_COLOR;
  }
  if (!bg.startsWith('#')) {
    return ACCENT_COLOR;
  }
  const hex = bg.slice(1);
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((c) => c + c)
          .join('')
      : hex.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = Number.parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const contrastWhite = 1.05 / (luminance + 0.05);
  const contrastBlack = (luminance + 0.05) / 0.05;
  return contrastWhite >= contrastBlack ? '#ffffff' : '#000000';
};

export const monthCellBackground = (isDropTarget: boolean, isCurrentMonth: boolean): string => {
  if (isDropTarget) {
    return ACCENT_BACKGROUND;
  }
  return isCurrentMonth ? '$background' : componentColors.surface.background;
};

/** Keep a press from also reaching the parent cell. */
export const stopPress = (e?: { stopPropagation?: () => void }): void => {
  e?.stopPropagation?.();
};

export const isToday = (date: Date): boolean => isSameDay(date, new Date());

/** Timed events render as positioned blocks; untimed live in day/all-day rows. */
export const isTimedEvent = (event: CalendarEvent): boolean =>
  event.end !== undefined &&
  event.end.getTime() > event.start.getTime() &&
  isSameDay(event.start, event.end) &&
  event.allDay !== true;

/** Single-light lift shadow shared with FloatingPanel (Axiom 14 overlay tier). */
export const LIFT_SHADOW = '0px 8px 28px rgba(0,0,0,0.18), 0px 2px 6px rgba(0,0,0,0.08)';
/** Minimum rendered height for a timed block (short events stay visible). */
export const MIN_BLOCK_PX = 18;
/** Resize handle hit zone (Axiom 12 touch-target floor). */
export { MIN_PRESS_TARGET as RESIZE_ZONE_PX } from '@repo/theme';
/** Month-view chip visual floor (hit slop fills the 44px target). */
export const MONTH_CHIP_MIN_PX = 24;

export interface NestedControlBox {
  width: number;
  height: number;
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
}

const getHours = (): number[] => Array.from({ length: 24 }, (_, i) => i);

/** Hour ticks speak the house time-of-day register without minutes ("2 PM"). */
export const formatHour = (hour: number): string =>
  formatTimeOfDay(new Date(2000, 0, 1, hour, 0, 0), { minutes: false });

export const weekdayNames = getWeekdayNames();
export const monthNames = getMonthNames();
export const hours = getHours();
