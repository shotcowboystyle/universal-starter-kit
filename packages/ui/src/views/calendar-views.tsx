import { FloatingPanel, Input } from '@repo/forms';
import {
  MIN_PRESS_TARGET,
  ensureFocusVisibleRing,
  formatDayLong,
  hairline,
  keyboardFocusRingProps,
  pressTargetHitSlop,
  wasKeyboardFocus,
} from '@repo/theme';
import type { KnobProps } from '@repo/theme';
import React from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { ScrollView as RNScrollView } from 'react-native';
import { Text, XStack, YStack, isWeb } from 'tamagui';

import { componentColors } from '../component-colors';
import { ScrollView } from '../ScrollView';
import { withInterp } from '../shared/t';

import { DayNumberDisc, NowIndicator } from './calendar-chrome';
import type { useCalendarInteractions } from './calendar-interactions';
import type { useCalendarKeyboard } from './calendar-keyboard';
import {
  MINUTES_PER_DAY,
  eventAccessibleLabel,
  formatTimeRangeLabel,
  layoutDayBlocks,
  minutesOfDay,
  minutesToY,
} from './calendar-math';
import { dateAtMinutes, formatDateKey, getMonthDays } from './calendar-shared';
import type {
  CalendarEvent,
  CalendarViewType,
  DayRangeState,
  MeasurableDayNode,
  ResizePreviewState,
} from './calendar-shared';
import {
  ACCENT_BACKGROUND,
  MIN_BLOCK_PX,
  MONTH_CHIP_MIN_PX,
  RESIZE_ZONE_PX,
  eventChipTextColor,
  formatHour,
  gridCellEdges,
  hairlineEnd,
  hours,
  isTimedEvent,
  isToday,
  monthCellBackground,
  stopPress,
  weekdayNames,
} from './calendar-style';
import type { NestedControlBox } from './calendar-style';
import { webOnlyProps } from './dom-interop';
import { dragSpread } from './drag-handlers';
import { orDefault } from './guards';

const MONTH_VISIBLE_EVENTS = 3;

/** Everything the period views read from the Calendar shell; they only render it. */
export interface CalendarViewContext {
  calendarId: string;
  isRTL: boolean;
  t: (text: string) => string;
  knobProps: KnobProps;
  nestedKnobs: KnobProps;
  nestedPx: number;
  nestedHitSlop: { top: number; bottom: number; left: number; right: number };
  nestedBox: NestedControlBox;
  onAccent: string | undefined;
  view: CalendarViewType;
  currentDate: Date;
  firstDayOfWeek: 0 | 1;
  slotMinutes: number;
  hourHeight: number;
  cellPad: number;
  chipGap: number;
  monthCellMinHeight: number;
  monthRowHardFloor: number;
  monthBodyHeight: number;
  setMonthBodyHeight: Dispatch<SetStateAction<number>>;
  /** Physical inset pair for JS-positioned time-grid overlays (mirrors under RTL). */
  overlayInset: { left: number; right: number };
  webLayoutTransition: KnobProps['transition'] | undefined;
  eventsByDate: Record<string, CalendarEvent[]>;
  renderEvent: ((event: CalendarEvent) => React.ReactNode) | undefined;
  onEventClick: ((event: CalendarEvent) => void) | undefined;
  onDateSelect: ((date: Date) => void) | undefined;
  overflowDayKey: string | null;
  setOverflowDayKey: Dispatch<SetStateAction<string | null>>;
  timeGridScrollRef: RefObject<RNScrollView | null>;
  interactions: ReturnType<typeof useCalendarInteractions>;
  keyboard: ReturnType<typeof useCalendarKeyboard>;
}

interface WithContext {
  ctx: CalendarViewContext;
}

type PressEvent = { stopPropagation?: () => void } | undefined;

/** Native drag responders own the tap (click is handled on release); otherwise a press activates the event. */
const eventPressHandler = ({ interactions, onEventClick }: CalendarViewContext, event: CalendarEvent) =>
  interactions.nativeDragEnabled
    ? undefined
    : (e?: PressEvent) => {
        e?.stopPropagation?.();
        if (!interactions.suppressClickRef.current) {
          onEventClick?.(event);
        }
      };

/** Selecting a day, unless the press is the tail of a drag. */
const dayPressHandler =
  ({ interactions, onDateSelect }: CalendarViewContext, day: Date) =>
  () => {
    if (!interactions.suppressClickRef.current) {
      onDateSelect?.(day);
    }
  };

/** Registers a day cell for native hit-testing (native drag only). */
const nativeDayRef = ({ interactions }: CalendarViewContext, key: string) =>
  interactions.nativeDragEnabled
    ? (node: MeasurableDayNode | null) => {
        interactions.registerDayRef(key, node);
      }
    : undefined;

const isActivationKey = (key: string): boolean => key === 'Enter' || key === ' ';

const eventA11yProps = (event: CalendarEvent, onEventClick: CalendarViewContext['onEventClick']) => ({
  role: 'button' as const,
  tabIndex: 0,
  'aria-label': eventAccessibleLabel(event),
  outlineWidth: 0,
  focusStyle: { outlineWidth: 0 },
  focusVisibleStyle: ensureFocusVisibleRing({ outlineOffset: -2 }),
  onKeyDown: (ke: React.KeyboardEvent) => {
    if (!isActivationKey(ke.key)) {
      return;
    }
    ke.preventDefault?.();
    ke.stopPropagation?.();
    onEventClick?.(event);
  },
});

// ---------------------------------------------------------------------------
// Event chip (month cells, all-day strip, overflow panel)
// ---------------------------------------------------------------------------

/** Custom `renderEvent` content: draggable only when drag is on, wrapped so it keeps the grab handlers. */
const CustomEventBadge = ({
  event,
  render,
  ctx,
}: WithContext & { event: CalendarEvent; render: (event: CalendarEvent) => React.ReactNode }) => {
  const { dragEnabled, webDragEnabled, draggingEventId, getEventDragProps } = ctx.interactions;
  if (!dragEnabled) {
    return <>{render(event)}</>;
  }
  // Wrap custom content so it stays draggable (callers that always
  // pass renderEvent must not lose drag to the default chip).
  return (
    <YStack
      cursor={webDragEnabled ? 'grab' : undefined}
      opacity={draggingEventId === event.id ? 0.4 : 1}
      {...dragSpread(getEventDragProps(event, 'day'))}>
      {render(event)}
    </YStack>
  );
};

export const EventBadge = ({
  event,
  compact = false,
  ctx,
}: WithContext & { event: CalendarEvent; compact?: boolean }) => {
  const { renderEvent, knobProps, onAccent, onEventClick, interactions } = ctx;
  const { webDragEnabled, draggingEventId, getEventDragProps } = interactions;
  if (renderEvent) {
    return (
      <CustomEventBadge
        event={event}
        render={renderEvent}
        ctx={ctx}
      />
    );
  }
  const lifted = draggingEventId === event.id;
  return (
    <YStack
      {...knobProps.borderRadius}
      backgroundColor={orDefault(event.color, ACCENT_BACKGROUND)}
      padding={compact ? '$1' : '$2'}
      // Month-view chips measured 23px tall — floor the visual
      // box at 24 and fill the rest of the 44 target with hit slop (real
      // 44 chips would break stacked chips inside month cells).
      minHeight={MONTH_CHIP_MIN_PX}
      justifyContent="center"
      hitSlop={pressTargetHitSlop(compact ? MONTH_CHIP_MIN_PX : 32)}
      opacity={lifted ? 0.4 : 1}
      hoverStyle={{ opacity: lifted ? 0.4 : 0.9 }}
      pressStyle={{ opacity: 0.8 }}
      cursor={webDragEnabled ? 'grab' : 'pointer'}
      {...eventA11yProps(event, onEventClick)}
      {...dragSpread(getEventDragProps(event, 'day'))}
      onPress={eventPressHandler(ctx, event)}>
      <Text
        {...knobProps.body}
        fontSize={compact ? '$1' : '$2'}
        numberOfLines={compact ? 1 : 2}
        color={eventChipTextColor(event.color, onAccent)}>
        {event.title}
      </Text>
    </YStack>
  );
};

// ---------------------------------------------------------------------------
// Month view
// ---------------------------------------------------------------------------

const MonthOverflow = ({
  day,
  dayKey,
  dayEvents,
  hiddenCount,
  ctx,
}: WithContext & { day: Date; dayKey: string; dayEvents: CalendarEvent[]; hiddenCount: number }) => {
  const { t, knobProps, nestedHitSlop, overflowDayKey, setOverflowDayKey } = ctx;
  return (
    <FloatingPanel
      open={overflowDayKey === dayKey}
      onOpenChange={(open) => {
        setOverflowDayKey(open ? dayKey : null);
      }}
      widthMode="fit-content"
      trigger={
        <XStack
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui is the cross-platform primitive (no native <button> on RN); role supplies the accessibility semantics
          role="button"
          aria-label={withInterp(t('Show all {{count}} events'), {
            count: dayEvents.length,
          })}
          cursor="pointer"
          paddingInlineStart="$1"
          hitSlop={nestedHitSlop}
          // Web: keep the "+N more" press from also selecting
          // the day cell. Native must not stop propagation —
          // the sheet trigger's own press lives on a parent.
          onPress={isWeb ? stopPress : undefined}
          hoverStyle={{ opacity: 0.7 }}
          {...{ 'data-calendar-overflow': String(hiddenCount) }}>
          <Text
            fontSize="$1"
            color={knobProps.textAccentColor}>
            {withInterp(t('+{{count}} more'), { count: hiddenCount })}
          </Text>
        </XStack>
      }>
      <YStack
        gap="$1"
        minWidth={220}
        {...{ 'data-calendar-overflow-panel': dayKey }}>
        <Text
          {...knobProps.heading}
          fontSize="$3">
          {formatDayLong(day)}
        </Text>
        {dayEvents.map((event) => (
          <EventBadge
            key={event.id}
            event={event}
            ctx={ctx}
          />
        ))}
      </YStack>
    </FloatingPanel>
  );
};

const MonthDayCell = ({
  day,
  dayIndex,
  weekIndex,
  totalWeeks,
  monthRowMinHeight,
  ctx,
}: WithContext & {
  day: Date;
  dayIndex: number;
  weekIndex: number;
  totalWeeks: number;
  monthRowMinHeight: number;
}) => {
  const { calendarId, t, currentDate, cellPad, chipGap, eventsByDate, onAccent, interactions, keyboard } = ctx;
  const { nestedPx, nestedHitSlop, nestedBox, nestedKnobs } = ctx;
  const isCurrentMonth = day.getMonth() === currentDate.getMonth();
  const dayKey = formatDateKey(day);
  const dayEvents = eventsByDate[dayKey] ?? [];
  const isDropTarget = interactions.dragGhost !== null && interactions.dropTargetKey === dayKey;
  const isFocused = keyboard.focusedDayKey === dayKey;
  const hiddenCount = dayEvents.length - MONTH_VISIBLE_EVENTS;
  const label = formatDayLong(day);

  return (
    <YStack
      id={`${calendarId}-day-${dayKey}`}
      {...webOnlyProps({ role: 'gridcell' })}
      aria-selected={isFocused || undefined}
      aria-label={
        dayEvents.length > 0 ? `${label}, ${withInterp(t('{{count}} events'), { count: dayEvents.length })}` : label
      }
      ref={nativeDayRef(ctx, dayKey)}
      flex={1}
      minHeight={monthRowMinHeight}
      // Interior hairline separators only — the panel frame
      // owns the outer edge (OPTICS: one device pixel, no
      // doubled rules at the last column/row).
      {...gridCellEdges(dayIndex < 6, weekIndex < totalWeeks - 1)}
      borderColor="$borderColor"
      backgroundColor={monthCellBackground(isDropTarget, isCurrentMonth)}
      padding={cellPad}
      gap={chipGap}
      outlineWidth={0}
      {...{ 'data-calendar-day': dayKey }}
      onPress={dayPressHandler(ctx, day)}
      cursor="pointer"
      hoverStyle={{ backgroundColor: componentColors.surface.background }}>
      <XStack
        justifyContent="flex-end"
        paddingInlineEnd="$1">
        <DayNumberDisc
          date={day}
          today={isToday(day)}
          inMonth={isCurrentMonth}
          focused={isFocused}
          onAccent={onAccent}
          nestedPx={nestedPx}
          nestedHitSlop={nestedHitSlop}
          nestedBox={nestedBox}
          label={nestedKnobs.label}
        />
      </XStack>
      <YStack gap={chipGap}>
        {dayEvents.slice(0, MONTH_VISIBLE_EVENTS).map((event) => (
          <EventBadge
            key={event.id}
            event={event}
            compact
            ctx={ctx}
          />
        ))}
        {hiddenCount > 0 && (
          <MonthOverflow
            day={day}
            dayKey={dayKey}
            dayEvents={dayEvents}
            hiddenCount={hiddenCount}
            ctx={ctx}
          />
        )}
      </YStack>
    </YStack>
  );
};

/**
 * Fit-first row floor (frame containment): the comfort floor
 * (size-stepped density) holds while the whole month fits the measured
 * body; when it would slice the last week at the panel edge, rows relax
 * to the hard floor so the month fits whole. Only below the hard floor
 * does the grid scroll — and then the window is sized to a whole-row
 * boundary, so no week row is sliced mid-row at rest.
 */
const monthRowMinHeightFor = (
  totalWeeks: number,
  { monthCellMinHeight, monthRowHardFloor, monthBodyHeight }: CalendarViewContext,
): number => {
  if (monthBodyHeight <= 0 || totalWeeks * monthCellMinHeight <= monthBodyHeight) {
    return monthCellMinHeight;
  }
  return totalWeeks * monthRowHardFloor <= monthBodyHeight
    ? monthRowHardFloor
    : monthBodyHeight / Math.max(1, Math.floor(monthBodyHeight / monthRowHardFloor));
};

const MonthWeekdayHeaders = ({ ctx }: WithContext) => {
  const { firstDayOfWeek, nestedKnobs, knobProps } = ctx;
  const headers = Array.from({ length: 7 }, (_, i) => weekdayNames[(firstDayOfWeek + i) % 7]);
  return (
    <XStack
      {...hairline.bottom}
      borderColor="$borderColor"
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui is the cross-platform primitive (no native <tr> on RN); role supplies the accessibility semantics
      role="row">
      {headers.map((day) => (
        <YStack
          key={day}
          flex={1}
          padding="$2"
          alignItems="center"
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui is the cross-platform primitive (no native <th> on RN); role supplies the accessibility semantics
          role="columnheader"
          {...{ backgroundColor: componentColors.surface.background }}>
          <Text
            {...nestedKnobs.label}
            fontWeight="500"
            color={knobProps.textAccentColor}>
            {day}
          </Text>
        </YStack>
      ))}
    </XStack>
  );
};

export const MonthView = ({ ctx }: WithContext) => {
  const { t, view, currentDate, firstDayOfWeek, keyboard, setMonthBodyHeight, interactions } = ctx;
  const monthDays = getMonthDays(currentDate, firstDayOfWeek);
  const totalWeeks = Math.ceil(monthDays.length / 7);
  const monthRowMinHeight = monthRowMinHeightFor(totalWeeks, ctx);

  return (
    <YStack
      flex={1}
      role="grid"
      aria-label={t('Calendar')}
      tabIndex={0}
      aria-activedescendant={keyboard.focusCellId}
      onFocus={keyboard.handleBodyFocus}
      onKeyDown={keyboard.handleBodyKeyDown}
      outlineWidth={0}
      {...{ 'data-calendar-body': view }}>
      <MonthWeekdayHeaders ctx={ctx} />
      {/* flexGrow content: week rows stretch to share the panel height so a
          5/6-week month fits without slicing the last row; scroll engages
          only below the per-row hard floor. */}
      <ScrollView
        flex={1}
        scrollEnabled={!interactions.scrollLocked}
        contentContainerStyle={{ flexGrow: 1 }}
        onLayout={(e) => {
          const next = e.nativeEvent.layout.height;
          setMonthBodyHeight((prev) => (prev === next ? prev : next));
        }}>
        <YStack flex={1}>
          {Array.from({ length: totalWeeks }).map((_, weekIndex) => (
            // basis:auto (not flex={1}): rows grow from their content and
            // share only the EXTRA space, so a crowded cell can never be
            // sliced by a fixed row share; scroll engages past the floor.
            <XStack
              key={weekIndex}
              flexGrow={1}
              flexShrink={0}
              flexBasis="auto"
              minHeight={monthRowMinHeight}
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui is the cross-platform primitive (no native <tr> on RN); role supplies the accessibility semantics
              role="row">
              {monthDays.slice(weekIndex * 7, (weekIndex + 1) * 7).map((day, dayIndex) => (
                <MonthDayCell
                  key={day.toISOString()}
                  day={day}
                  dayIndex={dayIndex}
                  weekIndex={weekIndex}
                  totalWeeks={totalWeeks}
                  monthRowMinHeight={monthRowMinHeight}
                  ctx={ctx}
                />
              ))}
            </XStack>
          ))}
        </YStack>
      </ScrollView>
    </YStack>
  );
};

// ---------------------------------------------------------------------------
// Time grid (week + day views)
// ---------------------------------------------------------------------------

/** A resize handle: 44px hit zone straddling the block's top or bottom edge (Axiom 12). */
const ResizeHandle = ({
  event,
  edge,
  blockHeight,
  ctx,
}: WithContext & { event: CalendarEvent; edge: 'start' | 'end'; blockHeight: number }) => {
  const { overlayInset, interactions } = ctx;
  const isStart = edge === 'start';
  const zoneInner = Math.min(RESIZE_ZONE_PX / 2, blockHeight / 2);
  const edgeProps = isStart
    ? { top: -RESIZE_ZONE_PX / 2, justifyContent: 'flex-end' as const, paddingBottom: 2 }
    : { bottom: -RESIZE_ZONE_PX / 2, justifyContent: 'flex-start' as const, paddingTop: 2 };
  return (
    <YStack
      position="absolute"
      {...overlayInset}
      {...edgeProps}
      height={RESIZE_ZONE_PX / 2 + zoneInner}
      cursor="ns-resize"
      zIndex={3}
      alignItems="center"
      opacity={0}
      hoverStyle={{ opacity: 1 }}
      {...webOnlyProps({
        onPointerDown: (e) => {
          interactions.handleResizePointerDown(event, edge, e);
        },
      })}
      {...{ 'data-calendar-resize': `${edge}:${event.id}` }}>
      <YStack
        width={28}
        height={3}
        borderRadius={2}
        backgroundColor="$accentColor"
      />
    </YStack>
  );
};

const TimedBlockBody = ({
  event,
  start,
  end,
  blockHeight,
  ctx,
}: WithContext & { event: CalendarEvent; start: Date; end: Date; blockHeight: number }) => {
  const { renderEvent, onAccent } = ctx;
  if (renderEvent) {
    return <>{renderEvent(event)}</>;
  }
  const color = eventChipTextColor(event.color, onAccent);
  return (
    <>
      <Text
        fontSize="$1"
        fontWeight="600"
        numberOfLines={1}
        color={color}>
        {event.title}
      </Text>
      {blockHeight >= 34 && (
        <Text
          fontSize="$1"
          numberOfLines={1}
          color={color}>
          {formatTimeRangeLabel(start, end)}
        </Text>
      )}
    </>
  );
};

/** Live duration label while resizing. */
const ResizeLabel = ({ preview, knobProps }: { preview: ResizePreviewState; knobProps: KnobProps }) => (
  <YStack
    position="absolute"
    top={-26}
    alignSelf="center"
    backgroundColor="$background"
    {...knobProps.borderRadius}
    borderWidth={1}
    borderColor="$borderColor"
    paddingHorizontal="$2"
    zIndex={5}
    pointerEvents="none"
    {...{ 'data-calendar-resize-label': 'true' }}>
    <Text
      fontSize="$1"
      color="$color">
      {formatTimeRangeLabel(preview.start, preview.end)}
    </Text>
  </YStack>
);

const TimedBlock = ({
  event,
  layout,
  ctx,
}: WithContext & { event: CalendarEvent; layout: { column: number; columns: number } }) => {
  const { knobProps, onEventClick, slotMinutes, hourHeight, webLayoutTransition, interactions } = ctx;
  const { resizePreview, draggingEventId, webDragEnabled, webResizeEnabled, getEventDragProps } = interactions;
  const preview = resizePreview?.id === event.id ? resizePreview : null;
  const start = preview ? preview.start : event.start;
  const end = preview ? preview.end : (event.end ?? event.start);
  const startMin = minutesOfDay(start);
  const endMin = Math.max(startMin + slotMinutes, startMin + (end.getTime() - start.getTime()) / 60_000);
  const blockHeight = Math.max(MIN_BLOCK_PX, minutesToY(endMin - startMin, hourHeight));
  const widthPct = 100 / layout.columns;
  // Overlap columns progress in READING direction (P-16): the physical
  // left offset is JS-computed %, so mirror it from the direction source.
  const leftPct = (ctx.isRTL ? layout.columns - 1 - layout.column : layout.column) * widthPct;

  return (
    <YStack
      position="absolute"
      top={minutesToY(startMin, hourHeight)}
      height={blockHeight}
      left={`${leftPct}%`}
      width={`${widthPct}%`}
      paddingInlineEnd={2}
      zIndex={preview ? 4 : 2}
      // Committed/reverted/snapped geometry jumps tween on web.
      transition={webLayoutTransition}>
      <YStack
        flex={1}
        {...knobProps.borderRadius}
        backgroundColor={orDefault(event.color, ACCENT_BACKGROUND)}
        padding="$1"
        overflow="hidden"
        opacity={draggingEventId === event.id ? 0.4 : 1}
        borderWidth={1}
        borderColor="$background"
        cursor={webDragEnabled ? 'grab' : 'pointer'}
        {...eventA11yProps(event, onEventClick)}
        {...dragSpread(getEventDragProps(event, 'slot'))}
        onPress={eventPressHandler(ctx, event)}>
        <TimedBlockBody
          event={event}
          start={start}
          end={end}
          blockHeight={blockHeight}
          ctx={ctx}
        />
      </YStack>

      {webResizeEnabled && (
        <>
          <ResizeHandle
            event={event}
            edge="start"
            blockHeight={blockHeight}
            ctx={ctx}
          />
          <ResizeHandle
            event={event}
            edge="end"
            blockHeight={blockHeight}
            ctx={ctx}
          />
        </>
      )}

      {preview && (
        <ResizeLabel
          preview={preview}
          knobProps={knobProps}
        />
      )}
    </YStack>
  );
};

const DayHeaders = ({ days, ctx }: WithContext & { days: Date[] }) => {
  const { knobProps, nestedKnobs, nestedPx, nestedHitSlop, nestedBox, onAccent } = ctx;
  return (
    <XStack
      {...hairline.bottom}
      borderColor="$borderColor">
      <YStack width={56} />
      {days.map((day) => (
        <YStack
          key={day.toISOString()}
          flex={1}
          padding="$2"
          alignItems="center"
          minHeight={MIN_PRESS_TARGET}
          cursor="pointer"
          {...{ backgroundColor: componentColors.surface.background }}
          onPress={dayPressHandler(ctx, day)}>
          <Text
            {...nestedKnobs.label}
            fontWeight="500"
            color={knobProps.textAccentColor}>
            {weekdayNames[day.getDay()]}
          </Text>
          <DayNumberDisc
            date={day}
            today={isToday(day)}
            inMonth
            focused={false}
            onAccent={onAccent}
            nestedPx={nestedPx}
            nestedHitSlop={nestedHitSlop}
            nestedBox={nestedBox}
            label={nestedKnobs.label}
          />
        </YStack>
      ))}
    </XStack>
  );
};

/** All-day / untimed strip (also the day-granularity drop row). */
const AllDayStrip = ({ days, ctx }: WithContext & { days: Date[] }) => {
  const { t, knobProps, eventsByDate, interactions } = ctx;
  return (
    <XStack
      {...hairline.bottom}
      borderColor="$borderColor"
      minHeight={MIN_PRESS_TARGET}>
      <YStack
        width={56}
        justifyContent="center"
        alignItems="flex-end"
        paddingInlineEnd="$2">
        <Text
          fontSize="$1"
          color={knobProps.textAccentColor}>
          {t('All day')}
        </Text>
      </YStack>
      {days.map((day) => {
        const dayKey = formatDateKey(day);
        const isDropTarget = interactions.dragGhost !== null && interactions.dropTargetKey === dayKey;
        const untimedEvents = (eventsByDate[dayKey] ?? []).filter((ev) => !isTimedEvent(ev));
        return (
          <YStack
            key={day.toISOString()}
            flex={1}
            {...hairlineEnd}
            borderColor="$borderColor"
            padding="$1"
            gap="$1"
            backgroundColor={isDropTarget ? ACCENT_BACKGROUND : undefined}
            {...{ 'data-calendar-day': dayKey }}
            ref={nativeDayRef(ctx, `allday:${dayKey}`)}
            onPress={dayPressHandler(ctx, day)}>
            {untimedEvents.map((event) => (
              <EventBadge
                key={event.id}
                event={event}
                compact
                ctx={ctx}
              />
            ))}
          </YStack>
        );
      })}
    </XStack>
  );
};

/** Overlap layout for one day's timed events. */
const layoutTimedEvents = (dayEvents: CalendarEvent[], slotMinutes: number) =>
  layoutDayBlocks(
    dayEvents.map((ev) => {
      const startMin = minutesOfDay(ev.start);
      const durationMin = ((ev.end?.getTime() ?? ev.start.getTime()) - ev.start.getTime()) / 60_000;
      return {
        id: ev.id,
        startMin,
        endMin: Math.min(MINUTES_PER_DAY, Math.max(startMin + slotMinutes, startMin + durationMin)),
      };
    }),
  );

const minutesBetween = (a: Date, b: Date): number => (b.getTime() - a.getTime()) / 60_000;

/** Drop-target slot highlight (ramp tint). */
const SlotTargetHighlight = ({ target, ctx }: WithContext & { target: { startMin: number; durationMin: number } }) => (
  <YStack
    position="absolute"
    {...ctx.overlayInset}
    top={minutesToY(target.startMin, ctx.hourHeight)}
    height={Math.max(MIN_BLOCK_PX, minutesToY(target.durationMin, ctx.hourHeight))}
    backgroundColor="$accentBackground"
    opacity={0.25}
    {...ctx.knobProps.borderRadius}
    borderWidth={1}
    borderColor="$accentColor"
    pointerEvents="none"
    zIndex={1}
    {...{ 'data-calendar-slot-target': 'true' }}
  />
);

/** Drag-to-create sketch. */
const CreateSketch = ({ draft, ctx }: WithContext & { draft: DayRangeState }) => (
  <YStack
    position="absolute"
    {...ctx.overlayInset}
    top={minutesToY(minutesOfDay(draft.start), ctx.hourHeight)}
    height={Math.max(MIN_BLOCK_PX, minutesToY(minutesBetween(draft.start, draft.end), ctx.hourHeight))}
    backgroundColor="$accentBackground"
    opacity={0.45}
    {...ctx.knobProps.borderRadius}
    borderWidth={1}
    borderColor="$accentColor"
    pointerEvents="none"
    zIndex={4}
    transition={ctx.webLayoutTransition}
    {...{ 'data-calendar-create-draft': 'true' }}>
    <Text
      fontSize="$1"
      color="$accentColor"
      padding="$1"
      numberOfLines={1}>
      {formatTimeRangeLabel(draft.start, draft.end)}
    </Text>
  </YStack>
);

/** Draft block + live-commit editor. */
const EditorBlock = ({ editor, ctx }: WithContext & { editor: DayRangeState }) => {
  const { t, knobProps, hourHeight, overlayInset, interactions } = ctx;
  const { draftTitle, setDraftTitle, commitEditor } = interactions;
  return (
    <YStack
      position="absolute"
      {...overlayInset}
      top={minutesToY(minutesOfDay(editor.start), hourHeight)}
      height={Math.max(MIN_BLOCK_PX + 6, minutesToY(minutesBetween(editor.start, editor.end), hourHeight))}
      zIndex={5}>
      <FloatingPanel
        open
        onOpenChange={(open) => {
          if (!open) {
            commitEditor();
          }
        }}
        widthMode="fit-content"
        trigger={
          <YStack
            {...knobProps.borderRadius}
            height="100%"
            backgroundColor="$accentBackground"
            opacity={0.9}
            borderWidth={1}
            borderColor="$accentColor"
            padding="$1"
            overflow="hidden"
            {...{ 'data-calendar-editor-block': 'true' }}>
            <Text
              fontSize="$1"
              fontWeight="600"
              color="$accentColor"
              numberOfLines={1}>
              {draftTitle || t('New event')}
            </Text>
          </YStack>
        }>
        <YStack
          gap="$2"
          minWidth={240}
          {...{ 'data-calendar-create-editor': 'true' }}>
          <Input
            label={t('Title')}
            placeholder={t('New event')}
            value={draftTitle}
            onChangeText={setDraftTitle}
            inputProps={{ autoFocus: true }}
          />
          <Text
            fontSize="$2"
            color={knobProps.textAccentColor}>
            {`${formatDayLong(editor.start)}, ${formatTimeRangeLabel(editor.start, editor.end)}`}
          </Text>
          <Text
            fontSize="$1"
            color={knobProps.textAccentColor}>
            {t('Changes apply when the editor closes')}
          </Text>
        </YStack>
      </FloatingPanel>
    </YStack>
  );
};

/** Keyboard slot cursor (discrete moves tween — Axiom 4). */
const SlotCursor = ({ day, ctx }: WithContext & { day: Date }) => {
  const { calendarId, knobProps, slotMinutes, hourHeight, overlayInset, webLayoutTransition, keyboard } = ctx;
  const { focusedSlotMin } = keyboard;
  return (
    <YStack
      id={`${calendarId}-slot-cursor`}
      {...webOnlyProps({ role: 'gridcell' })}
      aria-label={`${formatDayLong(day)}, ${formatTimeRangeLabel(
        dateAtMinutes(day, focusedSlotMin),
        dateAtMinutes(day, focusedSlotMin + slotMinutes),
      )}`}
      position="absolute"
      {...overlayInset}
      top={minutesToY(focusedSlotMin, hourHeight)}
      height={minutesToY(slotMinutes, hourHeight)}
      {...knobProps.borderRadius}
      {...keyboardFocusRingProps}
      pointerEvents="none"
      zIndex={3}
      transition={webLayoutTransition}
      {...{ 'data-calendar-slot-cursor': 'true' }}
    />
  );
};

/** The drag / create / keyboard overlays of one day column. */
const TimeColumnOverlays = ({ day, dayKey, ctx }: WithContext & { day: Date; dayKey: string }) => {
  const { view, keyboard, interactions } = ctx;
  const { slotTarget, createDraft, editorState } = interactions;
  const draftHere = createDraft?.dayKey === dayKey ? createDraft : null;
  const editorHere = editorState?.dayKey === dayKey ? editorState : null;
  const showCursor = view !== 'month' && keyboard.focusedDayKey === dayKey && wasKeyboardFocus();
  return (
    <>
      {slotTarget?.dayKey === dayKey && (
        <SlotTargetHighlight
          target={slotTarget}
          ctx={ctx}
        />
      )}
      {draftHere && !editorHere && (
        <CreateSketch
          draft={draftHere}
          ctx={ctx}
        />
      )}
      {editorHere && (
        <EditorBlock
          editor={editorHere}
          ctx={ctx}
        />
      )}
      {showCursor && (
        <SlotCursor
          day={day}
          ctx={ctx}
        />
      )}
    </>
  );
};

/** One day's timed events, laid out side by side where they overlap. */
const TimedBlocks = ({ dayKey, ctx }: WithContext & { dayKey: string }) => {
  const dayEvents = (ctx.eventsByDate[dayKey] ?? []).filter(isTimedEvent);
  const byId = new Map(dayEvents.map((ev) => [ev.id, ev]));
  return layoutTimedEvents(dayEvents, ctx.slotMinutes).map((block) => {
    const event = byId.get(block.id);
    return event ? (
      <TimedBlock
        key={event.id}
        event={event}
        layout={block}
        ctx={ctx}
      />
    ) : null;
  });
};

/** One day's column: hour lines, timed blocks and the drag/create/keyboard overlays. */
const TimeColumn = ({ day, ctx }: WithContext & { day: Date }) => {
  const { hourHeight, interactions } = ctx;
  const dayKey = formatDateKey(day);

  return (
    <YStack
      flex={1}
      height={24 * hourHeight}
      position="relative"
      {...hairlineEnd}
      borderColor="$borderColor"
      {...{ 'data-calendar-timecol': dayKey }}
      ref={nativeDayRef(ctx, dayKey)}
      {...(interactions.hasDom
        ? webOnlyProps({
            onPointerDown: (e) => {
              interactions.handleGridPointerDown(day, e);
            },
          })
        : null)}>
      {/* Hour lines */}
      {hours.map((hour) => (
        <YStack
          key={hour}
          height={hourHeight}
          {...hairline.bottom}
          borderColor={componentColors.divider}
          pointerEvents="none"
        />
      ))}

      <TimedBlocks
        dayKey={dayKey}
        ctx={ctx}
      />
      <TimeColumnOverlays
        day={day}
        dayKey={dayKey}
        ctx={ctx}
      />

      {/* Now indicator */}
      {isToday(day) && <NowIndicator hourHeight={hourHeight} />}
    </YStack>
  );
};

const HourGutter = ({ ctx }: WithContext) => (
  <YStack width={56}>
    {hours.map((hour) => (
      <YStack
        key={hour}
        height={ctx.hourHeight}
        alignItems="flex-end"
        paddingInlineEnd="$2">
        <Text
          fontSize="$1"
          color={ctx.knobProps.textAccentColor}>
          {formatHour(hour)}
        </Text>
      </YStack>
    ))}
  </YStack>
);

export const TimeGrid = ({ days, ctx }: WithContext & { days: Date[] }) => {
  const { t, view, keyboard, timeGridScrollRef, interactions } = ctx;
  return (
    <YStack
      flex={1}
      role="grid"
      aria-label={t('Calendar')}
      tabIndex={0}
      aria-activedescendant={keyboard.focusCellId}
      onFocus={keyboard.handleBodyFocus}
      onKeyDown={keyboard.handleBodyKeyDown}
      outlineWidth={0}
      {...{ 'data-calendar-body': view }}>
      <DayHeaders
        days={days}
        ctx={ctx}
      />
      <AllDayStrip
        days={days}
        ctx={ctx}
      />
      {/* Time grid body */}
      <ScrollView
        ref={timeGridScrollRef}
        flex={1}
        scrollEnabled={!interactions.scrollLocked}>
        <XStack>
          <HourGutter ctx={ctx} />
          {days.map((day) => (
            <TimeColumn
              key={day.toISOString()}
              day={day}
              ctx={ctx}
            />
          ))}
        </XStack>
      </ScrollView>
    </YStack>
  );
};
