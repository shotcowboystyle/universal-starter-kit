import { isSameDay } from './parts';

export type SelectionMode = 'single' | 'multiple' | 'range';

const MODES: ReadonlySet<string> = new Set(['single', 'multiple', 'range']);

export const isSelectionMode = (value: string): value is SelectionMode => MODES.has(value);

/** True when the date falls outside the inclusive [minDate, maxDate] window. */
export const isOutOfBounds = (date: Date, minDate?: Date, maxDate?: Date): boolean =>
  (minDate !== undefined && date < minDate) || (maxDate !== undefined && date > maxDate);

const byTime = (a: Date, b: Date) => a.getTime() - b.getTime();

const toggleMultiple = (selected: Date[], date: Date, limit: number): Date[] | null => {
  const existing = selected.findIndex((d) => isSameDay(d, date));
  if (existing !== -1) {
    return selected.filter((_, i) => i !== existing);
  }
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; toSorted is not guaranteed on the Hermes runtime
  return selected.length < limit ? [...selected, date].sort(byTime) : null;
};

const nextRange = (selected: Date[], date: Date): Date[] | null => {
  if (selected.length === 0 || selected.length === 2) {
    return [date];
  }
  if (selected.length !== 1) {
    return null;
  }
  if (isSameDay(date, selected[0])) {
    return [];
  }
  return date < selected[0] ? [date, selected[0]] : [selected[0], date];
};

/** The selection after pressing `date`; null when the press changes nothing. */
export const nextSelection = (mode: SelectionMode, selected: Date[], date: Date, limit: number): Date[] | null => {
  if (mode === 'single') {
    return [date];
  }
  return mode === 'multiple' ? toggleMultiple(selected, date, limit) : nextRange(selected, date);
};

export type RangePress = { kind: 'begin' } | { kind: 'cancel' } | { kind: 'commit'; start: Date; end: Date };

/** What pressing `date` does to a (start, end) range: begin a new one, cancel the start, or commit a pair. */
export const resolveRangePress = (start: Date | null, end: Date | null, date: Date): RangePress => {
  if (start === null || end !== null) {
    return { kind: 'begin' };
  }
  if (date < start) {
    return { kind: 'commit', start: date, end: start };
  }
  if (isSameDay(date, start)) {
    return { kind: 'cancel' };
  }
  return { kind: 'commit', start, end: date };
};

/** Multiple mode refuses further picks once `limit` dates are chosen. */
export const isSelectionCapped = (mode: SelectionMode, selectedCount: number, limit: number): boolean =>
  mode === 'multiple' && selectedCount >= limit;
