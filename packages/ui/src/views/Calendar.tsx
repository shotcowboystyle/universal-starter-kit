import { Button } from '@repo/forms';
import { elevationShadow, hairline } from '@repo/theme';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, Text, XStack, YStack, isWeb, styled } from 'tamagui';
import type { ScrollViewRef, YStackProps } from 'tamagui';

import { sectionHeading } from '../component-colors';
import { ViewSwitcher } from '../layouts/ViewSwitcher';

import { DragGhost, SettleGhost } from './calendar-chrome';
import { useCalendarInteractions } from './calendar-interactions';
import { useCalendarKeyboard } from './calendar-keyboard';
import { useCalendarLayout } from './calendar-layout';
import { minutesToY } from './calendar-math';
import { useCalendarNavigation } from './calendar-navigation';
import { slideVariant } from './calendar-period';
import { formatDateKey, getWeekDays } from './calendar-shared';
import type {
  CalendarEvent,
  CalendarEventDraft,
  CalendarEventMoveRange,
  CalendarViewType,
  MeasurableDayNode,
} from './calendar-shared';
import { MonthView, TimeGrid } from './calendar-views';
import type { CalendarViewContext } from './calendar-views';

export { eventChipTextColor } from './calendar-style';
export { computeEventMoveRange, findDayKeyAtPoint } from './calendar-shared';
export type {
  CalendarDayLayout,
  CalendarEvent,
  CalendarEventDraft,
  CalendarEventMoveRange,
  CalendarViewType,
} from './calendar-shared';

/**
 * Props for the generic Calendar component.
 */
export interface CalendarProps extends Omit<YStackProps, 'children'> {
  /** Array of events to display */
  events: CalendarEvent[];
  /** Custom render function for event badges */
  renderEvent?: (event: CalendarEvent) => React.ReactNode;
  /** Called when a date cell is selected */
  onDateSelect?: (date: Date) => void;
  /** Called when an event is clicked */
  onEventClick?: (event: CalendarEvent) => void;
  /**
   * Called when an event chip is dragged onto another day (month view /
   * all-day strip) or another time slot (week/day time grid).
   * Web uses pointer + DOM hit-testing; native uses the responder system +
   * measureInWindow hit-testing (best-effort — see calendar native DnD notes).
   * Day-level moves preserve the event's time-of-day and calendar-day span
   * (see {@link computeEventMoveRange}); slot-level moves preserve duration.
   */
  onEventMove?: (event: CalendarEvent, range: CalendarEventMoveRange) => void;
  /**
   * Called when an event is resized from its top/bottom handle in the
   * week/day time grid (web pointer only). Enables the resize handles.
   */
  onEventResize?: (event: CalendarEvent, range: CalendarEventMoveRange) => void;
  /**
   * Called when a drag-to-create editor commits (outside click / Escape —
   * live-commit, no Apply button). Enables press-drag on the empty
   * time grid and Enter-to-create on the focused slot.
   */
  onEventCreate?: (draft: CalendarEventDraft) => void;
  /** Enable drag of event chips (default: enabled when onEventMove is provided) */
  enableEventDrag?: boolean;
  /** Calendar view type (default: 'month') */
  viewType?: CalendarViewType;
  /** Initial date to display (defaults to today) */
  initialDate?: Date;
  /** Height of the calendar in pixels (default: 600) */
  height?: number;
  /** Show navigation controls (default: true) */
  showNavigation?: boolean;
  /** Show view type switcher (default: true) */
  showViewSwitcher?: boolean;
  /** First day of week: 0 = Sunday, 1 = Monday (default: 0) */
  firstDayOfWeek?: 0 | 1;
  /** Time-grid snap increment in minutes (default: 30) */
  slotMinutes?: number;
}

const isCalendarView = (value: string): value is CalendarViewType =>
  value === 'month' || value === 'week' || value === 'day';

/**
 * Slide-capable body surface for view/period switches. AnimatePresence hands
 * the `slide` variant ("<enter> <exit>", each fromStart|fromEnd|fade) to every
 * child through `custom`, so enter and exit are PAIRED and the exiting period
 * animates with the direction chosen at nav time — not a stale style
 * captured on its own render. v3 dropped `enterVariant`/`exitVariant`; the
 * variant resolves to `enter:`/`exit:` clauses instead.
 * Offsets are physical px; the caller mirrors them with `useDirection` so
 * "next" always enters from the reading-direction end (RTL-correct).
 */
const slideOffset = (edge: string): number => {
  if (edge === 'fromStart') {
    return -24;
  }
  return edge === 'fromEnd' ? 24 : 0;
};

const CalendarSlide = styled(YStack, {
  variants: {
    slide: {
      ':string': (pair: string) => {
        const [enter = 'fade', exit = 'fade'] = pair.split(' ');
        return {
          x: `0 enter:${slideOffset(enter)} exit:${slideOffset(exit)}`,
          opacity: '1 enter:0 exit:0',
        };
      },
    },
  } as const,
});

/** The month grid or the week/day time grid for the current view. */
const PeriodBody = ({ ctx }: { ctx: CalendarViewContext }) => {
  const { view, currentDate, firstDayOfWeek } = ctx;
  if (view === 'month') {
    return <MonthView ctx={ctx} />;
  }
  return (
    <TimeGrid
      days={view === 'week' ? getWeekDays(currentDate, firstDayOfWeek) : [currentDate]}
      ctx={ctx}
    />
  );
};

interface CalendarHeaderProps {
  title: string;
  view: CalendarViewType;
  showNavigation: boolean;
  showViewSwitcher: boolean;
  onPrevious: () => void;
  onToday: () => void;
  onNext: () => void;
  onViewChange: (view: CalendarViewType) => void;
  ctx: Pick<CalendarViewContext, 't' | 'knobProps'>;
}

const CalendarNavigation = ({
  onPrevious,
  onToday,
  onNext,
  ctx: { t, knobProps },
}: Pick<CalendarHeaderProps, 'onPrevious' | 'onToday' | 'onNext' | 'ctx'>) => (
  <XStack
    gap="2"
    alignItems="center">
    <Button
      size={knobProps.sizeToken}
      onPress={onPrevious}
      aria-label={t('Previous')}>
      {'<'}
    </Button>
    <Button
      size={knobProps.sizeToken}
      onPress={onToday}>
      {t('Today')}
    </Button>
    <Button
      size={knobProps.sizeToken}
      onPress={onNext}
      aria-label={t('Next')}>
      {'>'}
    </Button>
  </XStack>
);

const CalendarHeader = ({
  title,
  view,
  showNavigation,
  showViewSwitcher,
  onPrevious,
  onToday,
  onNext,
  onViewChange,
  ctx,
}: CalendarHeaderProps) => {
  const { t, knobProps } = ctx;
  if (!showNavigation && !showViewSwitcher) {
    return null;
  }
  return (
    <XStack
      {...knobProps.panelPadding}
      alignItems="center"
      justifyContent="space-between"
      {...hairline.bottom}
      borderColor="border-color">
      {showNavigation && (
        <CalendarNavigation
          onPrevious={onPrevious}
          onToday={onToday}
          onNext={onNext}
          ctx={ctx}
        />
      )}

      {/* Period title is the panel's section heading — shared scale;
          family still follows the heading font knob. */}
      <Text
        {...knobProps.heading}
        {...sectionHeading}>
        {title}
      </Text>

      {showViewSwitcher && (
        /* Canonical fused view picker: brings
           the 44px press-target floor + hitSlop (SP-FIXED) and the
           keyboard focus ring the hand-rolled ToggleGroup lacked. */
        <ViewSwitcher
          views={[
            { type: 'month', label: t('Month') },
            { type: 'week', label: t('Week') },
            { type: 'day', label: t('Day') },
          ]}
          currentView={view}
          onViewChange={(val) => {
            if (isCalendarView(val)) {
              onViewChange(val);
            }
          }}
        />
      )}
    </XStack>
  );
};

/** Group events by their start-day key. */
const groupEventsByDate = (events: CalendarEvent[]) => {
  const grouped: Record<string, CalendarEvent[]> = {};
  for (const event of events) {
    const key = formatDateKey(event.start);
    grouped[key] ??= [];
    grouped[key].push(event);
  }
  return grouped;
};

interface CalendarFrameProps extends Omit<YStackProps, 'children'> {
  ctx: CalendarViewContext;
  header: CalendarHeaderProps;
  announcement: string;
  motionKey: string;
  bodyEnterVariant: string | undefined;
  bodyExitVariant: string | undefined;
  height: number;
}

/** The calendar panel: header, live region, the period body (sliding) and the drag / settle ghosts. */
const CalendarFrame = ({
  ctx,
  header,
  announcement,
  motionKey,
  bodyEnterVariant,
  bodyExitVariant,
  height,
  ...stackProps
}: CalendarFrameProps) => {
  const { knobProps, onAccent, interactions } = ctx;
  const { transition } = knobProps;
  const { dragGhost, settle, clearSettle, containerNodeRef, refreshContainerOffset, nativeDragEnabled } = interactions;
  return (
    <YStack
      height={height}
      position="relative"
      overflow="hidden"
      backgroundColor="background"
      {...elevationShadow(knobProps.elevation)}
      {...stackProps}
      ref={
        nativeDragEnabled
          ? (node: MeasurableDayNode | null) => {
              containerNodeRef.current = node;
              refreshContainerOffset();
            }
          : undefined
      }
      onLayout={nativeDragEnabled ? refreshContainerOffset : undefined}>
      <CalendarHeader {...header} />

      {/* aria-live region: period + focus announcements (visually hidden) */}
      <YStack
        position="absolute"
        width={1}
        height={1}
        overflow="hidden"
        opacity={0}
        pointerEvents="none"
        aria-live="polite"
        {...{ 'data-calendar-live': 'true' }}>
        <Text>{announcement}</Text>
      </YStack>

      {/* Calendar Body — view/period switches slide+fade with PAIRED
          enter/exit: the leaving period exits toward where it came
          from while the new one slides in from the reading-direction end.
          Children are keyed per period inside one persistent AnimatePresence
          (keying the presence itself would drop the exit — the old wrapper
          unmounts before it can animate). `fullscreen` keeps both periods
          overlaid during the crossfade instead of stacking in flow. */}
      <YStack
        flex={1}
        overflow="hidden"
        position="relative">
        <AnimatePresence
          initial={false}
          custom={
            bodyEnterVariant === undefined ? undefined : { slide: `${bodyEnterVariant} ${bodyExitVariant ?? 'fade'}` }
          }>
          <CalendarSlide
            key={motionKey}
            position="absolute"
            inset={0}
            x={0}
            opacity={1}
            transition={transition}
            {...{ 'data-calendar-motion': motionKey }}>
            <PeriodBody ctx={ctx} />
          </CalendarSlide>
        </AnimatePresence>
      </YStack>

      {/* Drag ghost following the pointer / finger (lifted: shadow + scale) */}
      {dragGhost && (
        <DragGhost
          ghost={dragGhost}
          onAccent={onAccent}
          borderRadius={knobProps.borderRadius}
        />
      )}

      {/* FLIP settle: drop/cancel tweens the ghost into its final slot */}
      {settle && isWeb && (
        <SettleGhost
          key={settle.key}
          settle={settle}
          transition={transition}
          borderRadius={knobProps.borderRadius}
          onDone={clearSettle}
        />
      )}
    </YStack>
  );
};

/**
 * Generic calendar component.
 *
 * Month view is a day grid with honest "+N more" overflow (Axiom 6); week and
 * day views are real time grids with a now indicator, event drag (A-GESTURE
 * 1:1 tracking with FLIP settle on drop), edge resize with grid
 * snapping, and drag-to-create that opens a live-commit FloatingPanel editor
 * (no Apply button). View and period switches animate with
 * `knobProps.transition` (Axiom 4); `animation: none` renders every switch
 * instantly. Keyboard: arrows move day/slot focus, Enter opens or creates
 * (Axiom 12); an aria-live region announces period changes.
 *
 * @example
 * ```tsx
 * <Calendar
 *   events={events}
 *   onDateSelect={(date) => console.log(date)}
 *   onEventClick={(event) => console.log(event)}
 *   onEventMove={(event, range) => reschedule(event, range)}
 *   onEventResize={(event, range) => reschedule(event, range)}
 *   onEventCreate={(draft) => createEvent(draft)}
 * />
 * ```
 */
export const Calendar = (props: CalendarProps) => {
  const {
    events,
    renderEvent,
    onDateSelect,
    onEventClick,
    onEventMove,
    onEventResize,
    onEventCreate,
    enableEventDrag,
    viewType: initialViewType = 'month',
    initialDate,
    height = 600,
    showNavigation = true,
    showViewSwitcher = true,
    firstDayOfWeek = 0,
    slotMinutes = 30,
    ...stackProps
  } = props;
  const layout = useCalendarLayout();
  const { hourHeight, isRTL } = layout;
  const nav = useCalendarNavigation({ initialDate, initialView: initialViewType, firstDayOfWeek });
  const { currentDate, view } = nav;
  // Measured month-grid viewport (ScrollView onLayout) drives the fit logic.
  const [monthBodyHeight, setMonthBodyHeight] = useState(0);
  const [overflowDayKey, setOverflowDayKey] = useState<string | null>(null);
  const eventsByDate = useMemo(() => groupEventsByDate(events), [events]);

  // Event drag-and-drop, resize and drag-to-create
  // Web: window pointer listeners + document.elementFromPoint
  // Native: RN responder system + measureInWindow day-cell hit testing
  const interactions = useCalendarInteractions({
    enableEventDrag,
    onEventMove,
    onEventResize,
    onEventCreate,
    onEventClick,
    onDateSelect,
    slotMinutes,
    hourHeight,
    hasTransition: layout.hasTransition,
    t: layout.t,
  });

  // Keyboard focus + screen-reader announcements (Axiom 12)
  const keyboard = useCalendarKeyboard({
    calendarId: layout.calendarId,
    view,
    currentDate,
    setCurrentDate: nav.setCurrentDate,
    firstDayOfWeek,
    slotMinutes,
    isRTL,
    navDirectionRef: nav.navDirectionRef,
    hasNavigatedRef: nav.hasNavigatedRef,
    displayTitle: nav.displayTitle,
    editorStateRef: interactions.editorStateRef,
    onDateSelect,
    onEventCreate,
    openEditor: interactions.openEditor,
  });

  const timeGridScrollRef = useRef<ScrollViewRef>(null);
  useEffect(() => {
    if (view === 'month') {
      return;
    }
    // Land on the working morning (or the now line) instead of midnight.
    const target = Math.max(0, minutesToY(7 * 60, hourHeight) - 8);
    timeGridScrollRef.current?.scrollTo?.({ y: target, animated: false });
  }, [view, hourHeight]);

  const ctx: CalendarViewContext = {
    ...layout,
    view,
    currentDate,
    firstDayOfWeek,
    slotMinutes,
    monthBodyHeight,
    setMonthBodyHeight,
    eventsByDate,
    renderEvent,
    onEventClick,
    onDateSelect,
    overflowDayKey,
    setOverflowDayKey,
    timeGridScrollRef,
    interactions,
    keyboard,
  };

  // Enter/exit variants need a live transition token — at
  // animation:none we omit all three so switches are instant (AnimatePresence
  // then unmounts the leaving period between frames). Physical direction
  // mirrors under RTL so "next" enters from the reading end.
  // `initial={false}` keeps first paint settled (mount is not a jump).
  const physicalDir = nav.navDirectionRef.current * (isRTL ? -1 : 1);

  return (
    <CalendarFrame
      ctx={ctx}
      header={{
        title: nav.displayTitle,
        view,
        showNavigation,
        showViewSwitcher,
        onPrevious: nav.goToPrevious,
        onToday: nav.goToToday,
        onNext: nav.goToNext,
        onViewChange: nav.changeView,
        ctx,
      }}
      announcement={keyboard.announcement}
      motionKey={nav.motionKey}
      bodyEnterVariant={layout.hasTransition ? slideVariant(physicalDir, 'fromEnd', 'fromStart') : undefined}
      bodyExitVariant={layout.hasTransition ? slideVariant(physicalDir, 'fromStart', 'fromEnd') : undefined}
      height={height}
      {...stackProps}
    />
  );
};
