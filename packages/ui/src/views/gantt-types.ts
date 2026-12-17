import { isBoundedSpan } from './gantt-math';
import type { GanttResizeEdge, GanttSpan } from './gantt-math';

export type GanttBarIntent = 'accent' | 'error' | 'warning' | 'success';

/**
 * One drawn span on a Gantt row: a duration bar, or an open-ended one.
 *
 * BOTH BOUNDS ARE OPTIONAL, and an absent bound means the span is open at
 * that end — not that the caller forgot it. Each of the three shapes paints
 * differently, because a viewer must never read an edge nobody chose:
 *
 * | `start` | `end` | drawn as |
 * |---|---|---|
 * | set | set | a capped bar between the two dates (inclusive whole days) |
 * | set | absent | a bar from `start`, uncapped, running off the chart's end edge with a `»` |
 * | absent | set | a bar to `end`, uncapped, running off the chart's start edge with a `«` |
 * | absent | absent | a thin half-height RAIL across the whole chart, `«` and `»` at both ends |
 *
 * The rail is a different SHAPE on purpose. Painting an eternal span as a
 * full-width BAR would put two capped edges on screen at the chart's own
 * padding, and the reader would take that padding for a decision.
 *
 * Rescheduling needs both bounds. A span missing either one gets no drag
 * session, no resize handles and no keyboard moves — there is no second
 * edge to preserve a duration against. `progress` is likewise ignored on an
 * open span: a percentage of an unknown duration says nothing.
 */
export interface GanttTaskSpan {
  /**
   * Stable id, unique within the task. Used as the React key, the drag
   * session key and the `data-gantt-bar` attribute. Optional: a row's spans
   * fall back to `<task id>#<index>`.
   */
  id?: string;
  /** Span start date. Absent = open at the start. */
  start?: Date;
  /** Span end date (midnight ends are inclusive whole days — date-only fields). Absent = open at the end. */
  end?: Date;
  /**
   * Explicit bar color (hex/rgb/token). Passes through untouched — the
   * literal is the value (Axiom 11). Wins over `intent`.
   */
  color?: string;
  /** Semantic bar intent rendered via the theme ramps. */
  intent?: GanttBarIntent;
  /**
   * Optional completion 0–100. Paints a darker overlay on the bar (MS
   * Project-style progress). Omitted or 0 shows an empty bar. Ignored
   * on an open-ended span.
   */
  progress?: number;
  /** Bar label, when it should differ from the row's title. */
  title?: string;
}

/**
 * A Gantt task rendered as one row.
 *
 * The row carries ONE span by default — the task's own `start`/`end`, which
 * is what every caller before `spans` existed passes — or SEVERAL when
 * `spans` is set. Several is for one logical subject that ships a variant
 * per period: three rules named `..._2026`, `..._2027`, `..._2028` are one
 * emitter and want one row carrying three strips, not three unrelated rows.
 */
export interface GanttTask extends GanttTaskSpan {
  /** Unique task identifier */
  id: string;
  /** Task title shown in the label column and the bar's accessible name */
  title: string;
  /**
   * Several spans on this one row. When set and non-empty it REPLACES the
   * task's own `start`/`end` as the thing drawn; the label column still
   * shows one row. Leave it off for the one-bar-per-row shape, which is
   * unchanged in every respect down to the `data-gantt-bar` attribute.
   */
  spans?: GanttTaskSpan[];
  /** Any additional data */
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- exported row shape: consumers attach their own fields, which only the consumer's renderers read
  [key: string]: unknown;
}

/**
 * Which span of a row a callback is about.
 *
 * A single-span row reports `index: 0` and `key: task.id`, so a caller that
 * never sets `spans` can keep ignoring this argument entirely.
 */
export interface GanttSpanRef {
  /** The span itself — the task object for a single-span row. */
  span: GanttTaskSpan;
  /** Position within `task.spans`, or 0 for a single-span row. */
  index: number;
  /** Stable key: `span.id`, else `task.id` (single-span) or `<task id>#<index>`. */
  key: string;
}

/** New start/end range produced by a bar drag-move. */
export interface GanttItemMoveRange {
  start: Date;
  end: Date;
}

/** The span as a closed duration, or null when either bound is open. */
export const boundedSpan = (ref: GanttSpanRef): GanttSpan | null => {
  const { span } = ref;
  return isBoundedSpan(span) ? { start: span.start, end: span.end } : null;
};

/**
 * The spans a row draws, in paint order.
 *
 * A task with no `spans` IS its own single span and takes the task id as its
 * key, so every data attribute, drag session and callback on the
 * one-bar-per-row path is exactly what it was before `spans` existed.
 */
export const resolveSpans = (task: GanttTask): GanttSpanRef[] => {
  const list = task.spans;
  if (!list || list.length === 0) {
    return [{ span: task, index: 0, key: task.id }];
  }
  return list.map((span, index) => ({ span, index, key: span.id ?? `${task.id}#${index}` }));
};

export const clampProgress = (value: number | undefined): number | null => {
  if (value === undefined || !Number.isFinite(value)) {
    return null;
  }
  return Math.min(100, Math.max(0, value));
};

/** Live move-drag session: pointer travel and the whole-day delta it would commit. */
export interface DragPreview {
  key: string;
  dx: number;
  dayDelta: number;
}

/** Live edge-resize session: the clamped logical travel and the whole-day delta it would commit. */
export interface ResizePreview {
  key: string;
  edge: GanttResizeEdge;
  logicalDx: number;
  dayDelta: number;
}
