import { ensureKeyboardModalityTracking, hairline, useResolvedKnobs } from '@repo/theme';
import { useCallback, useRef, useState } from 'react';
import type { ComponentProps, ReactNode, RefObject } from 'react';
import { ScrollView as RNScrollView } from 'react-native';
import { Text, XStack, YStack, isWeb } from 'tamagui';
import type { YStackProps } from 'tamagui';

import { componentColors } from '../component-colors';
import { useDirection } from '../hooks/use-direction';
import { AsyncBoundary } from '../layouts/AsyncBoundary';
import { ScrollView } from '../ScrollView';
import { useTranslation } from '../shared/i18n';
import { Skeleton } from '../Skeleton';

import { useGanttBarSessions } from './gantt-bar-sessions';
import { ganttMetrics, useGanttScale, useGanttScroll } from './gantt-chart-hooks';
import { SCROLLER_DIRECTION } from './gantt-context';
import type { GanttChartLayout, GanttViewContext } from './gantt-context';
import { useGanttMarker } from './gantt-marker';
import type { GanttZoom } from './gantt-math';
import { GanttAxisRow, GanttChartBody, GanttHeader, GanttLabelColumn } from './gantt-parts';
import type { GanttItemMoveRange, GanttSpanRef, GanttTask } from './gantt-types';

export type { GanttBarIntent, GanttItemMoveRange, GanttSpanRef, GanttTask, GanttTaskSpan } from './gantt-types';

// The chart canvas needs real scroll events to drive the pinned axis follower,
// but Tamagui's styled ScrollView does not deliver onScroll on native — use the
// raw RN ScrollView there (web keeps the Tamagui scroller unchanged).
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: RNScrollView accepts every prop CanvasScroller receives below (horizontal, onScroll, style)
const CanvasScroller = (isWeb ? ScrollView : RNScrollView) as typeof ScrollView;

/**
 * Props for the generic GanttView component.
 */
export interface GanttViewProps extends Omit<YStackProps, 'children'> {
  /** Tasks to display (one row per task) */
  tasks: GanttTask[];
  /** Initial zoom level (default: 'week') */
  zoom?: GanttZoom;
  /** Called when the zoom level changes via the switcher */
  onZoomChange?: (zoom: GanttZoom) => void;
  /** Called when a task bar is pressed */
  onItemPress?: (task: GanttTask) => void;
  /**
   * Called when a bar is rescheduled onto new dates — by a horizontal drag
   * (whole bar moves, duration preserved), by keyboard arrows on a focused
   * bar (ArrowLeft/ArrowRight = 1 day, Shift = 7 days), or by an edge-resize
   * drag (start or end adjusts independently, duration changes; web
   * pointer only). All paths preserve wall-clock times and snap to whole
   * days. Web drags use pointer tracking (Escape cancels); native uses the
   * responder system (best-effort — scroll locks while dragging).
   *
   * `span` names WHICH span of a multi-span row moved. A single-span row
   * reports `{ index: 0, key: task.id }` and the span object IS the task, so
   * a two-argument handler stays correct and needs no change.
   *
   * Only fully-bounded spans reschedule: an open-ended one has no second
   * edge to hold a duration against, so it is never dragged and this never
   * fires for it.
   */
  onItemMove?: (task: GanttTask, range: GanttItemMoveRange, span?: GanttSpanRef) => void;
  /**
   * Enable bar rescheduling — pointer drag, keyboard arrows, and edge
   * resize (default: enabled when onItemMove is provided).
   */
  enableItemDrag?: boolean;
  /** Whether data is loading (skeleton shows only while there are no tasks) */
  isLoading?: boolean;
  /**
   * Failed load. Wins over the empty state — never shows
   * empty chrome.
   */
  error?: Error | ReactNode;
  /** Retry handler for the default error UI. */
  onRetry?: () => void;
  /** Title for the default empty state */
  emptyTitle?: string;
  /** Description for the default empty state */
  emptyDescription?: string;
  /** Height of the chart in pixels (default steps with the size knob) */
  height?: number;
  /** Width of the task-label column in pixels (default: 180) */
  labelWidth?: number;
  /** Show the today line (default: true) */
  showToday?: boolean;
  /** Show the "Today" scroll button (default: true) */
  showNavigation?: boolean;
  /** Show the zoom-level switcher (default: true) */
  showZoomSwitcher?: boolean;
  /** First day of week for week alignment: 0 = Sunday, 1 = Monday (default: 0) */
  firstDayOfWeek?: 0 | 1;
  /** Date scrolled into view on mount (defaults to today) */
  initialDate?: Date;
  /**
   * Controlled marker date — a playhead the caller owns.
   *
   * Independent of both `showToday`, which pins a line to the real today and
   * cannot move, and `initialDate`, which only picks the mount scroll
   * position. Set it and a marker line paints across the axis and the rows
   * with a grab handle on the axis; leave it unset and nothing renders. The
   * component never moves it on its own — it draws exactly the date it is
   * given, which is what makes an as-of view possible.
   */
  markerDate?: Date;
  /**
   * Called when the marker is scrubbed: drag its axis handle, or focus the
   * handle and press ArrowLeft/ArrowRight (Shift = 7 days). Fires per whole
   * day crossed, not per pointer move, and Escape mid-drag fires once more
   * with the date the drag started from.
   */
  onMarkerDateChange?: (date: Date) => void;
  /**
   * Enable scrubbing the marker (default: enabled when `onMarkerDateChange`
   * is provided). A marker with no callback still renders, read-only.
   */
  enableMarkerDrag?: boolean;
  /** Accessible name for the marker handle (default: "Marker"). */
  markerLabel?: string;
}

// ── Interaction constants (gesture recognition, not animation timing) ──

// ── Loading skeleton (mirrors the real anatomy) ────────

/** Deterministic per-index bar offsets/widths (never Math.random). */
const SKELETON_BARS = [
  { x: 24, width: 120 },
  { x: 96, width: 180 },
  { x: 180, width: 140 },
  { x: 64, width: 220 },
  { x: 240, width: 110 },
] as const;

const GanttSkeleton = ({ labelWidth, rowHeight }: { labelWidth: number; rowHeight: number }) => {
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  const edgePad = knobProps.panelPadding.padding;
  return (
    <YStack
      width="100%"
      aria-busy
      aria-label={t('Loading')}
      {...{ 'data-gantt-skeleton': 'true' }}>
      <XStack
        height={rowHeight}
        alignItems="center"
        {...hairline.bottom}
        borderColor="$borderColor">
        <XStack
          width={labelWidth}
          paddingHorizontal={edgePad}>
          <Skeleton
            width={64}
            height={12}
          />
        </XStack>
        <Skeleton
          width={220}
          height={12}
        />
      </XStack>
      {SKELETON_BARS.map((bar, i) => (
        <XStack
          key={`${bar.x}-${bar.width}`}
          height={rowHeight}
          alignItems="center"
          {...(i < SKELETON_BARS.length - 1 ? hairline.bottom : null)}
          borderColor={componentColors.divider}>
          <XStack
            width={labelWidth}
            paddingHorizontal={edgePad}>
            <Skeleton
              width={i % 2 === 0 ? 96 : 72}
              height={12}
            />
          </XStack>
          <YStack paddingLeft={bar.x}>
            <Skeleton
              variant="rounded"
              width={bar.width}
              height={Math.max(10, rowHeight - 20)}
            />
          </YStack>
        </XStack>
      ))}
    </YStack>
  );
};

/** Zoom level state; changes are reported to the caller. */
const useGanttZoom = (initialZoom: GanttZoom, onZoomChange: ((zoom: GanttZoom) => void) | undefined) => {
  const [zoom, setZoom] = useState<GanttZoom>(initialZoom);
  const changeZoom = useCallback(
    (next: GanttZoom) => {
      setZoom(next);
      onZoomChange?.(next);
    },
    [onZoomChange],
  );
  return { zoom, changeZoom };
};

/** Which bar / row is hovered or focused, and whether the focus came from the keyboard (ring). */
const useBarFocusState = () => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedBarId, setFocusedBarId] = useState<string | null>(null);
  const [barKeyboardRing, setBarKeyboardRing] = useState(false);
  return { hoveredId, setHoveredId, focusedBarId, setFocusedBarId, barKeyboardRing, setBarKeyboardRing };
};

interface InteractionOptions {
  onItemMove: GanttViewProps['onItemMove'] | undefined;
  onItemPress: GanttViewProps['onItemPress'] | undefined;
  markerDate: Date | undefined;
  onMarkerDateChange: ((date: Date) => void) | undefined;
  enableMarkerDrag: boolean | undefined;
  dragEnabled: boolean;
  hasDom: boolean;
  webDragEnabled: boolean;
  nativeDragEnabled: boolean;
  pxPerDay: number;
  dirSignRef: RefObject<number>;
  setAnnouncement: (text: string) => void;
  t: (text: string) => string;
}

/** The bar sessions and the marker share one cleanup slot: starting one ends the other. */
const useGanttInteractions = (options: InteractionOptions) => {
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const bars = useGanttBarSessions({ ...options, dragCleanupRef });
  const marker = useGanttMarker({ ...options, dragCleanupRef });
  return { bars, marker };
};

/** Mirror state: RTL flips the canvas and inverts drag/keyboard deltas. */
const useGanttDirection = () => {
  const rtl = useDirection() === 'rtl';
  // Physical→logical sign: +1 physical-right is "later" in LTR, "earlier" in RTL.
  const dirSign = rtl ? -1 : 1;
  const dirSignRef = useRef(dirSign);
  // oxlint-disable-next-line react/refs -- latest-value ref: pointer handlers must see the committed direction in the same render pass
  dirSignRef.current = dirSign;
  /** Mirror an LTR canvas offset: same value anchored from the other edge. */
  const canvasPos = useCallback((x: number) => (rtl ? { right: x } : { left: x }), [rtl]);
  return { rtl, dirSign, dirSignRef, canvasPos };
};

/** Which drag surfaces are live: web pointer sessions need a DOM, native responders need a non-web host. */
const dragFlags = ({ hasMoveHandler, enableItemDrag }: { hasMoveHandler: boolean; enableItemDrag?: boolean }) => {
  const dragEnabled = (enableItemDrag ?? hasMoveHandler) && hasMoveHandler;
  const hasDom = isWeb && typeof window !== 'undefined' && typeof document !== 'undefined';
  return { dragEnabled, hasDom, webDragEnabled: dragEnabled && hasDom, nativeDragEnabled: dragEnabled && !isWeb };
};

/** Which async state the chart is in: a first load shows the skeleton, an empty settled list the empty state; an error wins over both. */
const loadState = (error: Error | ReactNode, isLoading: boolean, taskCount: number) => {
  const hasError = Boolean(error);
  return { showSkeleton: !hasError && isLoading && taskCount === 0, empty: !hasError && !isLoading && taskCount === 0 };
};

const trackKeyboardModality = () => {
  if (typeof document !== 'undefined') {
    ensureKeyboardModalityTracking();
  }
};

interface CanvasScrollProps {
  scrollRef: RefObject<RNScrollView | null>;
  scrollLocked: boolean;
  onScroll: ComponentProps<typeof CanvasScroller>['onScroll'];
  onLayout: ComponentProps<typeof CanvasScroller>['onLayout'];
  children: ReactNode;
}

/** The chart's horizontal scroller: the raw RN ScrollView on native (it delivers onScroll), the styled one on web. */
const GanttCanvasScroller = ({ scrollRef, scrollLocked, onScroll, onLayout, children }: CanvasScrollProps) => (
  <CanvasScroller
    keyboardShouldPersistTaps="handled"
    ref={scrollRef}
    horizontal
    {...(isWeb ? { flex: 1 } : null)}
    scrollEnabled={!scrollLocked}
    showsHorizontalScrollIndicator
    onScroll={onScroll}
    scrollEventThrottle={16}
    onLayout={onLayout}
    style={isWeb ? SCROLLER_DIRECTION : [{ flex: 1 }, SCROLLER_DIRECTION]}>
    {children}
  </CanvasScroller>
);

/**
 * Generic Gantt view: one row per task, a horizontal time axis with
 * day/week/month zoom levels, duration bars positioned from start/end dates,
 * and a today line. Bars press to `onItemPress`; with `onItemMove` they drag
 * horizontally with 1:1 pointer tracking (A-GESTURE), a snapped drop preview
 * and live date label, and whole-day snapping on release (the commit
 * jump tweens on web). Focused bars also reschedule from the keyboard
 * (ArrowLeft/ArrowRight = 1 day, Shift+Arrow = 7 days — an aria-live region
 * announces the new range), and edge handles resize start/end independently
 * with the same snapped-preview + Escape-cancel semantics (web pointer;
 * native resize deferred). Loading / empty / error are honest first-class
 * states (Axiom 6) via AsyncBoundary.
 *
 * The time axis stays pinned while rows scroll vertically (labels and rows
 * share one vertical scroller so alignment is structural); the label column
 * stays pinned while the canvas scrolls horizontally — the axis strip is a
 * scroll-follower synchronized with the canvas scroller, which works on web
 * and native alike.
 *
 * Under RTL (`useDirection()`), the timeline mirrors: time flows
 * right→left, the axis/bars/today line reflect, and drag/keyboard deltas
 * invert so "toward earlier dates" always matches the visual direction.
 * Native RTL follows `I18nManager` (best-effort — not device-verified).
 *
 * Three things make it a TRACK view as well as a schedule. A span's bounds
 * are both optional, and the missing side paints as an uncapped edge (or, with
 * neither bound, a half-height rail) instead of an invented date. A row can
 * carry SEVERAL spans via `task.spans`, so one subject that ships a variant
 * per period reads as one row. And `markerDate` is a controlled playhead the
 * caller owns — scrubbed by dragging its handle on the axis or by arrows on
 * the focused handle, reported through `onMarkerDateChange` — independent of
 * the today line, which stays pinned to the real today.
 *
 * @example
 * ```tsx
 * <GanttView
 *   tasks={tasks}
 *   zoom="week"
 *   onItemPress={(task) => openTask(task)}
 *   onItemMove={(task, range) => reschedule(task, range)}
 * />
 * ```
 *
 * @example A track view: open-ended spans, several per row, a scrubbed marker.
 * ```tsx
 * <GanttView
 *   tasks={[
 *     { id: "fed", title: "Federal true-up", spans: [
 *       { id: "2026", start: jan(2026), end: dec(2026) },
 *       { id: "2027", start: jan(2027), end: dec(2027) },
 *     ] },
 *     { id: "vat", title: "VAT", start: jan(2025) },   // no end: open at the end
 *     { id: "base", title: "Base policy" },            // no dates: a rail
 *   ]}
 *   markerDate={asOf}
 *   onMarkerDateChange={setAsOf}
 * />
 * ```
 */
export const GanttView = (props: GanttViewProps) => {
  const {
    tasks,
    zoom: initialZoom = 'week',
    onZoomChange,
    onItemPress,
    onItemMove,
    enableItemDrag,
    isLoading = false,
    error = null,
    onRetry,
    emptyTitle,
    emptyDescription,
    height: heightProp,
    labelWidth = 180,
    showToday = true,
    showNavigation = true,
    showZoomSwitcher = true,
    firstDayOfWeek = 0,
    initialDate,
    markerDate,
    onMarkerDateChange,
    enableMarkerDrag,
    markerLabel,
    ...stackProps
  } = props;
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  const { zoom, changeZoom } = useGanttZoom(initialZoom, onZoomChange);
  trackKeyboardModality();
  const direction = useGanttDirection();
  const { rtl, dirSign, canvasPos } = direction;
  // Keyboard-reschedule announcements (Kanban/TreeView announcer pattern).
  const [announcement, setAnnouncement] = useState('');
  const focus = useBarFocusState();

  const metrics = ganttMetrics(knobProps, heightProp, zoom);
  const { pxPerDay } = metrics;
  const scale = useGanttScale({ tasks, zoom, firstDayOfWeek, markerDate, pxPerDay, showToday });
  const { range, chartWidth } = scale;
  const scroll = useGanttScroll({ range, pxPerDay, labelWidth, chartWidth, rtl, zoom, initialDate });
  // Bar drag / resize / keyboard sessions + the controlled marker.
  const flags = dragFlags({ hasMoveHandler: onItemMove !== undefined, enableItemDrag });
  const { bars, marker } = useGanttInteractions({
    onItemMove,
    onItemPress,
    markerDate,
    onMarkerDateChange,
    enableMarkerDrag,
    ...flags,
    pxPerDay,
    dirSignRef: direction.dirSignRef,
    setAnnouncement,
    t,
  });

  const chart: GanttChartLayout = {
    zoom,
    chartWidth,
    ticks: scale.ticks,
    months: scale.months,
    weekends: scale.weekends,
    todayX: scale.todayX,
    todayColX: scale.todayColX,
    markerX: scale.markerX,
    markerDate,
    markerName: markerLabel ?? t('Marker'),
    hasDom: flags.hasDom,
    ...marker,
  };
  const ctx: GanttViewContext = {
    t,
    knobProps,
    rtl,
    dirSign,
    canvasPos,
    tasks,
    range,
    pxPerDay,
    labelWidth,
    rowHeight: metrics.rowHeight,
    axisHeight: metrics.axisHeight,
    barInset: metrics.barInset,
    barHeight: metrics.barHeight,
    railHeight: metrics.railHeight,
    // Layout props (left) only tween on web — the RN driver cannot animate
    // layout, so native keeps committed jumps instant (Axiom 4 note).
    webLayoutTransition: isWeb ? knobProps.transition : undefined,
    ...focus,
    ...flags,
    onItemPress,
    chart,
    ...bars,
  };

  const scrollLocked = bars.drag !== null || bars.resize !== null || marker.markerDragging;
  const { showSkeleton, empty } = loadState(error, isLoading, tasks.length);

  return (
    <AsyncBoundary
      loading={
        showSkeleton ? (
          <GanttSkeleton
            labelWidth={labelWidth}
            rowHeight={metrics.rowHeight}
          />
        ) : (
          false
        )
      }
      empty={empty}
      error={error}
      onRetry={onRetry}
      emptyTitle={emptyTitle ?? t('No tasks')}
      emptyDescription={emptyDescription}
      {...stackProps}>
      <YStack
        height={metrics.height}
        overflow="hidden"
        backgroundColor="$background"
        // Panel-tier lift follows the elevation knob (the gantt frame
        // is a themed surface, same as Calendar / Kanban columns).
        elevation={knobProps.elevation}
        // Container clip: the frame rounds and clips; rows stay square.
        {...knobProps.containerRadius}
        {...{
          'data-gantt-view': zoom,
          'data-size': knobProps.size,
          'data-density': knobProps.density,
        }}>
        <GanttHeader
          ctx={ctx}
          rangeLabel={scale.rangeLabel}
          showNavigation={showNavigation}
          showZoomSwitcher={showZoomSwitcher}
          onToday={scroll.handleToday}
          onZoomChange={changeZoom}
        />

        <GanttAxisRow
          ctx={ctx}
          axisScrollRef={scroll.axisScrollRef}
        />

        {/* Body: labels + chart share one vertical scroller so rows stay
            aligned; the chart owns its horizontal scroller so bars never
            paint past the frame. */}
        <ScrollView
          flex={1}
          scrollEnabled={!scrollLocked}>
          <XStack {...{ 'data-gantt-scroll-body': 'true' }}>
            <GanttLabelColumn ctx={ctx} />

            {/* Timeline chart. On native the scroller is the raw RN ScrollView:
                Tamagui's styled ScrollView does not deliver onScroll there, and
                the pinned axis follower depends on it. */}
            <GanttCanvasScroller
              scrollRef={scroll.hScrollRef}
              scrollLocked={scrollLocked}
              onScroll={scroll.handleCanvasScroll}
              onLayout={scroll.handleCanvasLayout}>
              <GanttChartBody ctx={ctx} />
            </GanttCanvasScroller>
          </XStack>
        </ScrollView>

        {/* Screen-reader announcements for keyboard rescheduling (visually
            hidden — Kanban/TreeView announcer pattern). */}
        <YStack
          position="absolute"
          width={1}
          height={1}
          overflow="hidden"
          opacity={0}
          pointerEvents="none"
          aria-live="assertive"
          aria-atomic
          {...{ 'data-gantt-live': 'true' }}>
          <Text>{announcement}</Text>
        </YStack>
      </YStack>
    </AsyncBoundary>
  );
};
