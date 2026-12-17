import type { KnobProps } from '@repo/theme';
import type { Dispatch, RefObject, SetStateAction } from 'react';

import type { DragHandlerProps } from './drag-handlers';
import type { GanttRange, GanttResizeEdge, GanttTick, GanttZoom } from './gantt-math';
import type { DragPreview, GanttSpanRef, GanttTask, ResizePreview } from './gantt-types';

/** Everything the Gantt chart parts read from the GanttView shell; they only render it. */
export interface GanttViewContext {
  t: (text: string) => string;
  knobProps: KnobProps;
  rtl: boolean;
  /** +1 in LTR, -1 in RTL. */
  dirSign: number;
  /** Mirror an LTR canvas offset: same value anchored from the other edge. */
  canvasPos: (x: number) => { right: number } | { left: number };
  tasks: GanttTask[];
  range: GanttRange;
  pxPerDay: number;
  labelWidth: number;
  rowHeight: number;
  axisHeight: number;
  barInset: number;
  barHeight: number;
  railHeight: number;
  webLayoutTransition: KnobProps['transition'] | undefined;
  hoveredId: string | null;
  setHoveredId: Dispatch<SetStateAction<string | null>>;
  focusedBarId: string | null;
  setFocusedBarId: Dispatch<SetStateAction<string | null>>;
  barKeyboardRing: boolean;
  setBarKeyboardRing: Dispatch<SetStateAction<boolean>>;
  drag: DragPreview | null;
  resize: ResizePreview | null;
  suppressClickRef: RefObject<boolean>;
  dragEnabled: boolean;
  webDragEnabled: boolean;
  nativeDragEnabled: boolean;
  onItemPress: ((task: GanttTask) => void) | undefined;
  getBarDragProps: (task: GanttTask, ref: GanttSpanRef) => DragHandlerProps;
  handleResizePointerDown: (
    task: GanttTask,
    ref: GanttSpanRef,
    edge: GanttResizeEdge,
    e: { button?: number; clientX: number; clientY: number; stopPropagation?: () => void },
  ) => void;
  chart: GanttChartLayout;
  handleBarKeyboardMove: (
    task: GanttTask,
    ref: GanttSpanRef,
    key: 'ArrowLeft' | 'ArrowRight',
    shiftKey: boolean,
  ) => void;
}

/** Axis bands, ticks and marker state the chart parts draw. */
export interface GanttChartLayout {
  zoom: GanttZoom;
  chartWidth: number;
  ticks: GanttTick[];
  months: { x: number; width: number; label: string; key: string }[];
  weekends: { x: number; width: number; key: string }[];
  todayX: number | null;
  todayColX: number | null;
  markerX: number | null;
  markerDate: Date | undefined;
  markerName: string;
  markerDragEnabled: boolean;
  markerDragging: boolean;
  hasDom: boolean;
  handleMarkerPointerDown: (e: { button?: number; clientX: number; stopPropagation?: () => void }) => void;
  markerNativeProps: DragHandlerProps;
  handleMarkerKeyboardMove: (key: 'ArrowLeft' | 'ArrowRight', shiftKey: boolean) => void;
}

/** Scrollers keep a fixed left-to-right axis: the timeline's x coordinates are physical. */
export const SCROLLER_DIRECTION = { direction: 'ltr' } as const;
