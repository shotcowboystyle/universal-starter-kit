import { Button } from '@repo/forms';
import { formatAbsoluteDate, formatDayOfMonth, hairline, hairlineWidth, useReadableTextOn } from '@repo/theme';
import type { KeyboardEvent } from 'react';
import { Text, XStack, YStack, isWeb } from 'tamagui';

import { componentColors, sectionHeading } from '../component-colors';
import { ViewSwitcher } from '../layouts/ViewSwitcher';
import { ScrollView } from '../ScrollView';

import { webOnlyProps } from './dom-interop';
import { dragSpread } from './drag-handlers';
import { GanttBar } from './gantt-bar';
import { SCROLLER_DIRECTION } from './gantt-context';
import type { GanttViewContext } from './gantt-context';
import type { GanttZoom } from './gantt-math';
import { resolveSpans } from './gantt-types';
import type { GanttTask } from './gantt-types';
import { isNonEmpty } from './guards';

const ACCENT_BACKGROUND = '$accentBackground';

const isGanttZoom = (value: string): value is GanttZoom => value === 'day' || value === 'week' || value === 'month';

/**
 * Inline-END hairline rule for the label column edge (same SB-M-1215 pattern
 * as Calendar/Sidebar: tamagui's RN `borderEndWidth` does not compile to
 * working CSS on web, so web takes CSS logical props + the low-DPI fallback
 * class; native takes the RN logical prop).
 */
const hairlineEnd = isWeb
  ? {
      borderInlineEndWidth: hairlineWidth,
      borderInlineEndStyle: 'solid' as const,
      className: 'mp-hairline-ie',
    }
  : { borderEndWidth: hairlineWidth };

const labelRowBackground = (selected: boolean, hovered: boolean): string => {
  if (selected) {
    return ACCENT_BACKGROUND;
  }
  return hovered ? componentColors.interactive.background : 'transparent';
};

/** Row-identity label: selected fill gets readable on-accent ink. */
const GanttTaskName = ({ title, selected, body }: { title: string; selected: boolean; body: object }) => {
  const ink = useReadableTextOn(selected ? ACCENT_BACKGROUND : undefined);
  return (
    <Text
      {...body}
      numberOfLines={1}
      color={selected && isNonEmpty(ink) ? ink : '$color'}>
      {title}
    </Text>
  );
};

/** A row is "selected" when any of ITS spans holds focus (single-span rows: `focusedBarId === task.id`). */
const rowStateFor = ({ tasks, focusedBarId, hoveredId }: GanttViewContext, task: GanttTask, index: number) => {
  const refs = resolveSpans(task);
  return {
    refs,
    selected: refs.some((ref) => ref.key === focusedBarId),
    hovered: hoveredId === task.id,
    last: index === tasks.length - 1,
  };
};

/** Row hover wiring. Tamagui forwards onHoverIn/onHoverOut at runtime; the RN-flavored View prop type omits them. */
const rowHoverProps = ({ setHoveredId }: GanttViewContext, task: GanttTask) =>
  webOnlyProps({
    onHoverIn: () => {
      setHoveredId(task.id);
    },
    onHoverOut: () => {
      setHoveredId((id) => (id === task.id ? null : id));
    },
  });

// ── Header ────────────────────────────────────────────────────

interface GanttHeaderProps {
  ctx: GanttViewContext;
  rangeLabel: string;
  showNavigation: boolean;
  showZoomSwitcher: boolean;
  onToday: () => void;
  onZoomChange: (zoom: GanttZoom) => void;
}

export const GanttHeader = ({
  ctx: { t, knobProps, chart },
  rangeLabel,
  showNavigation,
  showZoomSwitcher,
  onToday,
  onZoomChange,
}: GanttHeaderProps) => {
  if (!showNavigation && !showZoomSwitcher) {
    return null;
  }
  return (
    <XStack
      {...knobProps.panelPadding}
      alignItems="center"
      justifyContent="space-between"
      {...knobProps.gap}
      {...hairline.bottom}
      borderColor="$borderColor">
      {showNavigation && (
        <Button
          size={knobProps.sizeToken}
          onPress={onToday}>
          {t('Today')}
        </Button>
      )}

      {/* Range title is the panel's section heading — shared scale. */}
      <Text
        {...knobProps.heading}
        {...sectionHeading}
        numberOfLines={1}>
        {rangeLabel}
      </Text>

      {showZoomSwitcher && (
        /* Canonical fused view picker. */
        <ViewSwitcher
          views={[
            { type: 'day', label: t('Day') },
            { type: 'week', label: t('Week') },
            { type: 'month', label: t('Month') },
          ]}
          currentView={chart.zoom}
          onViewChange={(val) => {
            if (isGanttZoom(val)) {
              onZoomChange(val);
            }
          }}
        />
      )}
    </XStack>
  );
};

// ── Axis ──────────────────────────────────────────────────────

/** The marker's grab handle on the axis: scrubbed by pointer, responder or arrow keys. */
const MarkerHandle = ({ ctx }: { ctx: GanttViewContext }) => {
  const { canvasPos, chart } = ctx;
  const { markerX, markerDate, markerName, markerDragEnabled, markerDragging, hasDom } = chart;
  if (markerX === null) {
    return null;
  }
  const onKeyDown = (ke: KeyboardEvent) => {
    if (ke.key !== 'ArrowLeft' && ke.key !== 'ArrowRight') {
      return;
    }
    ke.preventDefault?.();
    ke.stopPropagation?.();
    chart.handleMarkerKeyboardMove(ke.key, ke.shiftKey);
  };
  // The marker is scrubbed on the AXIS, never on the rows — a press inside a
  // row stays a press on that bar.
  return (
    <>
      <YStack
        position="absolute"
        {...canvasPos(markerX - 1)}
        top={0}
        bottom={0}
        width={2}
        backgroundColor="$color12"
        opacity={0.9}
        pointerEvents="none"
      />
      <YStack
        position="absolute"
        {...canvasPos(markerX - 12)}
        top={0}
        bottom={0}
        width={24}
        alignItems="center"
        justifyContent="flex-end"
        paddingBottom={2}
        zIndex={4}
        cursor={markerDragEnabled ? 'ew-resize' : undefined}
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role, jsx-a11y/role-has-required-aria-props -- Tamagui YStack is the cross-platform primitive; the slider's value is a date, so aria-valuetext carries it instead of a numeric aria-valuenow
        role="slider"
        tabIndex={markerDragEnabled ? 0 : -1}
        aria-label={markerName}
        aria-valuetext={markerDate ? formatAbsoluteDate(markerDate) : undefined}
        {...(markerDragEnabled && hasDom
          ? webOnlyProps({
              onPointerDown: (e) => {
                chart.handleMarkerPointerDown(e);
              },
            })
          : null)}
        {...dragSpread(chart.markerNativeProps)}
        onKeyDown={onKeyDown}
        {...{ 'data-gantt-marker-handle': 'true' }}>
        <YStack
          width={11}
          height={9}
          borderRadius={2}
          backgroundColor="$color12"
          opacity={markerDragging ? 1 : 0.9}
          pointerEvents="none"
        />
      </YStack>
    </>
  );
};

/** The time-axis strip: weekend and today columns, month bands, day ticks, the marker handle. */
const AxisStrip = ({ ctx }: { ctx: GanttViewContext }) => {
  const { knobProps, canvasPos, axisHeight, pxPerDay, chart } = ctx;
  const { zoom, chartWidth, weekends, todayColX, months, ticks } = chart;
  return (
    <XStack
      width={chartWidth}
      height={axisHeight}
      position="relative"
      {...{
        backgroundColor: componentColors.surface.background,
        'data-gantt-axis': zoom,
      }}>
      {weekends.map((col) => (
        <YStack
          key={`axis-we-${col.key}`}
          position="absolute"
          {...canvasPos(col.x)}
          top={0}
          bottom={0}
          width={col.width}
          backgroundColor={componentColors.interactive.background}
          opacity={0.7}
          pointerEvents="none"
        />
      ))}
      {todayColX !== null && (
        <YStack
          position="absolute"
          {...canvasPos(todayColX)}
          top={0}
          bottom={0}
          width={pxPerDay}
          backgroundColor="$accentBackground"
          opacity={0.16}
          pointerEvents="none"
        />
      )}
      {months.map((band) =>
        band.width < 36 ? null : (
          <Text
            key={band.key}
            position="absolute"
            {...canvasPos(band.x + 4)}
            top={2}
            width={Math.max(0, band.width - 8)}
            {...knobProps.label}
            color={knobProps.textAccentColor}
            numberOfLines={1}>
            {band.label}
          </Text>
        ),
      )}
      {ticks.map((tick) => (
        <Text
          key={tick.date.toISOString()}
          position="absolute"
          {...canvasPos(tick.x + 4)}
          top={axisHeight / 2}
          {...knobProps.label}
          color={knobProps.textAccentColor}
          numberOfLines={1}>
          {formatDayOfMonth(tick.date)}
        </Text>
      ))}
      <YStack
        position="absolute"
        left={0}
        right={0}
        top={axisHeight / 2}
        height={hairlineWidth}
        backgroundColor={componentColors.divider}
        pointerEvents="none"
      />
      <MarkerHandle ctx={ctx} />
    </XStack>
  );
};

/**
 * Pinned axis row: the "Task" header cell + the time-axis strip stay put while
 * rows scroll vertically. The strip is a scroll-follower of the canvas
 * scroller (works web + native), so the tick grid and bars can never drift
 * apart horizontally.
 */
export const GanttAxisRow = ({
  ctx,
  axisScrollRef,
}: {
  ctx: GanttViewContext;
  axisScrollRef: React.ComponentProps<typeof ScrollView>['ref'];
}) => {
  const { t, knobProps, labelWidth, axisHeight } = ctx;
  return (
    <XStack
      {...hairline.bottom}
      borderColor="$borderColor"
      {...{ 'data-gantt-axis-row': 'true' }}>
      <XStack
        width={labelWidth}
        flexShrink={0}
        height={axisHeight}
        alignItems="center"
        paddingHorizontal={knobProps.panelPadding.padding}
        {...hairlineEnd}
        borderColor="$borderColor"
        {...{ backgroundColor: componentColors.surface.background }}>
        <Text
          {...knobProps.label}
          color={knobProps.textAccentColor}
          numberOfLines={1}>
          {t('Task')}
        </Text>
      </XStack>
      <ScrollView
        ref={axisScrollRef}
        horizontal
        flex={1}
        scrollEnabled={false}
        showsHorizontalScrollIndicator={false}
        style={SCROLLER_DIRECTION}>
        <AxisStrip ctx={ctx} />
      </ScrollView>
    </XStack>
  );
};

// ── Body ──────────────────────────────────────────────────────

/** Selecting a label row focuses its first bar; with a press handler it also presses the task. */
const labelRowPress = (ctx: GanttViewContext, task: GanttTask, firstKey: string) => {
  const { onItemPress, suppressClickRef, setFocusedBarId, setBarKeyboardRing } = ctx;
  return () => {
    if (onItemPress && suppressClickRef.current) {
      return;
    }
    setFocusedBarId(firstKey);
    setBarKeyboardRing(false);
    onItemPress?.(task);
  };
};

/** Task label column. */
export const GanttLabelColumn = ({ ctx }: { ctx: GanttViewContext }) => {
  const { knobProps, tasks, labelWidth, rowHeight, onItemPress } = ctx;
  return (
    <YStack
      width={labelWidth}
      flexShrink={0}
      {...hairlineEnd}
      borderColor="$borderColor">
      {tasks.map((task, index) => {
        const { refs, selected, hovered, last } = rowStateFor(ctx, task, index);
        return (
          <XStack
            key={task.id}
            height={rowHeight}
            alignItems="center"
            paddingHorizontal={knobProps.panelPadding.padding}
            {...(last ? null : hairline.bottom)}
            borderColor={componentColors.divider}
            backgroundColor={labelRowBackground(selected, hovered)}
            cursor={onItemPress ? 'pointer' : undefined}
            {...rowHoverProps(ctx, task)}
            onPress={labelRowPress(ctx, task, refs[0]?.key ?? task.id)}
            {...{ 'data-gantt-row-label': task.id }}>
            <GanttTaskName
              title={task.title}
              selected={selected}
              body={knobProps.body}
            />
          </XStack>
        );
      })}
    </YStack>
  );
};

/** Weekend shading, the today column and the vertical grid lines (under the rows). */
const GanttGrid = ({ ctx }: { ctx: GanttViewContext }) => {
  const { canvasPos, pxPerDay, chart } = ctx;
  const { weekends, todayColX, ticks } = chart;
  return (
    <>
      {weekends.map((col) => (
        <YStack
          key={`body-we-${col.key}`}
          position="absolute"
          {...canvasPos(col.x)}
          top={0}
          bottom={0}
          width={col.width}
          backgroundColor={componentColors.interactive.background}
          opacity={0.55}
          pointerEvents="none"
          {...{ 'data-gantt-weekend': col.key }}
        />
      ))}
      {todayColX !== null && (
        <YStack
          position="absolute"
          {...canvasPos(todayColX)}
          top={0}
          bottom={0}
          width={pxPerDay}
          backgroundColor="$accentBackground"
          opacity={0.12}
          pointerEvents="none"
          {...{ 'data-gantt-today-col': 'true' }}
        />
      )}
      {ticks.map((tick) => (
        <YStack
          key={tick.date.toISOString()}
          position="absolute"
          {...canvasPos(tick.x)}
          top={0}
          bottom={0}
          width={hairlineWidth}
          backgroundColor={tick.major ? '$borderColor' : componentColors.divider}
          pointerEvents="none"
        />
      ))}
    </>
  );
};

/** The marker and today lines above the bars (non-interactive). */
const GanttLines = ({ ctx }: { ctx: GanttViewContext }) => {
  const { canvasPos, chart } = ctx;
  const { markerX, markerDragging, todayX } = chart;
  return (
    <>
      {/* Marker line (controlled — the caller owns the date) */}
      {markerX !== null && (
        <YStack
          position="absolute"
          {...canvasPos(markerX - 1)}
          top={0}
          bottom={0}
          width={2}
          backgroundColor="$color12"
          opacity={markerDragging ? 0.95 : 0.75}
          pointerEvents="none"
          zIndex={2}
          {...{ 'data-gantt-marker': 'true' }}
        />
      )}

      {/* Today line (above bars, non-interactive) */}
      {todayX !== null && (
        <YStack
          position="absolute"
          {...canvasPos(todayX - 1)}
          top={0}
          bottom={0}
          width={2}
          backgroundColor="$accentBackground"
          opacity={0.9}
          pointerEvents="none"
          zIndex={2}
          {...{ 'data-gantt-today': 'true' }}
        />
      )}
    </>
  );
};

/** Task rows with their bars. */
const GanttRows = ({ ctx }: { ctx: GanttViewContext }) => (
  <>
    {ctx.tasks.map((task, index) => {
      const { refs, selected, hovered, last } = rowStateFor(ctx, task, index);
      return (
        <XStack
          key={task.id}
          height={ctx.rowHeight}
          position="relative"
          {...(last ? null : hairline.bottom)}
          borderColor={componentColors.divider}
          backgroundColor={selected || hovered ? componentColors.interactive.background : 'transparent'}
          {...rowHoverProps(ctx, task)}
          {...{ 'data-gantt-row': task.id }}>
          {refs.map((spanRef) => (
            <GanttBar
              key={spanRef.key}
              task={task}
              spanRef={spanRef}
              ctx={ctx}
            />
          ))}
        </XStack>
      );
    })}
  </>
);

/** Rows + grid + today line, inside the horizontally scrolling chart. */
export const GanttChartBody = ({ ctx }: { ctx: GanttViewContext }) => (
  <YStack
    width={ctx.chart.chartWidth}
    position="relative"
    {...{ 'data-gantt-chart': 'true' }}>
    <YStack
      position="relative"
      {...{ 'data-gantt-body': 'true' }}>
      <GanttGrid ctx={ctx} />
      <GanttRows ctx={ctx} />
      <GanttLines ctx={ctx} />
    </YStack>
  </YStack>
);
