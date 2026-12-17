import { useCallback, useState } from 'react';
import type { ComponentProps } from 'react';
import { Separator, Text, View, XStack, YStack, useMedia } from 'tamagui';

import { formCommonColors, formInputColors } from '../../shared/color-ramps';
import { t } from '../../shared/t';

import { MonthPanel, useDualMonthNav } from './month-panel';
import { CalendarDays, isSameDay, useCalendarKnobs, useDateNavigation } from './parts';
import type { CalendarData } from './parts';
import { isOutOfBounds, isSelectionCapped, isSelectionMode, nextSelection } from './selection';
import type { SelectionMode } from './selection';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CalendarMode = SelectionMode;

export interface CalendarProps {
  /** Which selection mode to use. Defaults to "range". */
  mode?: CalendarMode;
  /** Show tabs to switch between modes. Defaults to true. */
  showTabs?: boolean;
  /** Currently selected dates (controlled). */
  selectedDates?: Date[];
  /** Called when dates change. */
  onDatesChange?: (dates: Date[]) => void;
  /** Min selectable date. */
  minDate?: Date;
  /** Max selectable date. */
  maxDate?: Date;
  /** Max number of dates in "multiple" mode. Defaults to 10. */
  limit?: number;
}

// ---------------------------------------------------------------------------
// Range status helpers
// ---------------------------------------------------------------------------

const RANGE_START = 'range-start';

type RangeStatus = 'none' | typeof RANGE_START | 'range-end' | 'in-range' | 'selected-single';

const NO_RANGE_STATUS: RangeStatus = 'none';

const isStrictlyBetween = (day: Date, start: Date, end: Date): boolean => day > start && day < end;

const bandStatus = (day: Date, start: Date, end: Date): RangeStatus => {
  if (isSameDay(day, start)) {
    return RANGE_START;
  }
  if (isSameDay(day, end)) {
    return 'range-end';
  }
  return isStrictlyBetween(day, start, end) ? 'in-range' : NO_RANGE_STATUS;
};

const getRangeStatus = (day: Date, dates: Date[]): RangeStatus => {
  if (dates.length < 2) {
    return dates.length === 1 && isSameDay(day, dates[0]) ? 'selected-single' : NO_RANGE_STATUS;
  }
  const [start, end] = dates.slice(0, 2).toSorted((a, b) => a.getTime() - b.getTime());
  return bandStatus(day, start, end);
};

// ---------------------------------------------------------------------------
// CalendarDayGrid — unified day grid supporting all modes
// ---------------------------------------------------------------------------

interface CalendarDayGridProps {
  calendarData: CalendarData;
  selectedDates: Date[];
  onDayPress: (date: Date) => void;
  mode: CalendarMode;
  minDate?: Date;
  maxDate?: Date;
  selectionCapped?: boolean;
}

const rangeStripePlacement = (status: RangeStatus) => {
  if (status === RANGE_START) {
    return { insetInlineStart: '50%', insetInlineEnd: 0, width: '50%' } as const;
  }
  if (status === 'range-end') {
    return { insetInlineStart: 0, insetInlineEnd: '50%', width: '50%' } as const;
  }
  return { insetInlineStart: 0, insetInlineEnd: 0, width: '100%' } as const;
};

const renderRangeStripe = (day: Date, selectedDates: Date[], transition: ComponentProps<typeof View>['transition']) => {
  const rangeStatus = getRangeStatus(day, selectedDates);
  if (rangeStatus !== 'in-range' && rangeStatus !== RANGE_START && rangeStatus !== 'range-end') {
    return null;
  }
  return (
    <View
      transition={transition}
      position="absolute"
      height="100%"
      zIndex={0}
      backgroundColor={formInputColors.background.focus}
      enterStyle={{ opacity: 0 }}
      exitStyle={{ opacity: 0 }}
      opacity={1}
      {...rangeStripePlacement(rangeStatus)}
    />
  );
};

const getModeLabel = (mode: CalendarMode) => {
  if (mode === 'range') {
    return t('Range');
  }
  return mode === 'single' ? t('Single') : t('Multiple');
};

const CalendarDayGrid = ({
  calendarData,
  selectedDates,
  onDayPress,
  mode,
  minDate,
  maxDate,
  selectionCapped,
}: CalendarDayGridProps) => {
  const { knobProps } = useCalendarKnobs();
  return (
    <CalendarDays
      calendarData={calendarData}
      minDate={minDate}
      maxDate={maxDate}
      selectionCapped={selectionCapped}
      skipEmptyWeeks
      isSelected={(day) => {
        if (mode === 'range') {
          const status = getRangeStatus(day, selectedDates);
          return status === RANGE_START || status === 'range-end' || status === 'selected-single';
        }
        return selectedDates.some((date) => isSameDay(date, day));
      }}
      onSelect={onDayPress}
      selectedBackground={formInputColors.background.focus}
      onToday={() => {
        onDayPress(new Date());
      }}
      rangeStripe={mode === 'range' ? (day) => renderRangeStripe(day, selectedDates, knobProps.transition) : undefined}
    />
  );
};

// ---------------------------------------------------------------------------
// CalendarPanel — one month panel with header + grid
// ---------------------------------------------------------------------------

interface CalendarPanelProps {
  displayDate: Date;
  selectedDates: Date[];
  onDayPress: (date: Date) => void;
  onNavigateMonth: (months: number) => void;
  onSetDisplayDate: (date: Date) => void;
  mode: CalendarMode;
  minDate?: Date;
  maxDate?: Date;
  selectionCapped?: boolean;
  showPrev?: boolean;
  showNext?: boolean;
}

const CalendarPanel = ({
  displayDate,
  selectedDates,
  onDayPress,
  onNavigateMonth,
  onSetDisplayDate,
  mode,
  minDate,
  maxDate,
  selectionCapped,
  showPrev = true,
  showNext = true,
}: CalendarPanelProps) => (
  <MonthPanel
    displayDate={displayDate}
    onSetDisplayDate={onSetDisplayDate}
    onPrevMonth={() => {
      onNavigateMonth(-1);
    }}
    onNextMonth={() => {
      onNavigateMonth(1);
    }}
    showPrev={showPrev}
    showNext={showNext}>
    {(calendarData) => (
      <CalendarDayGrid
        calendarData={calendarData}
        selectedDates={selectedDates}
        onDayPress={onDayPress}
        mode={mode}
        minDate={minDate}
        maxDate={maxDate}
        selectionCapped={selectionCapped}
      />
    )}
  </MonthPanel>
);

const CALENDAR_MODES = ['range', 'single', 'multiple'] as const;

const CalendarModeTabs = ({ mode, onModeChange }: { mode: CalendarMode; onModeChange: (mode: string) => void }) => {
  const { knobProps } = useCalendarKnobs();
  const { px } = knobProps.nestedControl;
  return (
    <XStack
      alignSelf="center"
      width={px * 7}
      {...knobProps.borderRadius}
      borderWidth={knobProps.borderRadius.borderWidth || 1}
      borderColor={formCommonColors.divider}
      backgroundColor="$backgroundStrong"
      padding={2}>
      {CALENDAR_MODES.map((m) => (
        <View
          key={m}
          flex={1}
          height={px}
          alignItems="center"
          justifyContent="center"
          cursor="pointer"
          theme={mode === m ? 'accent' : undefined}
          backgroundColor={mode === m ? '$background' : 'transparent'}
          onPress={() => {
            onModeChange(m);
          }}
          data-nested-px={px}>
          <Text
            {...knobProps.label}
            {...knobProps.textWeight}
            fontWeight={mode === m ? '600' : '400'}>
            {getModeLabel(m)}
          </Text>
        </View>
      ))}
    </XStack>
  );
};

// ---------------------------------------------------------------------------
// Calendar — inline calendar with optional mode tabs
// ---------------------------------------------------------------------------

interface CalendarSelectionInput {
  modeProp: CalendarMode | undefined;
  controlledDates: Date[] | undefined;
  onDatesChange: ((dates: Date[]) => void) | undefined;
  minDate: Date | undefined;
  maxDate: Date | undefined;
  limit: number;
}

/** Mode + selection state (controlled or internal) and the press/mode handlers. */
const useCalendarSelection = ({
  modeProp,
  controlledDates,
  onDatesChange,
  minDate,
  maxDate,
  limit,
}: CalendarSelectionInput) => {
  const [internalMode, setInternalMode] = useState<CalendarMode>(modeProp ?? 'range');
  const mode = modeProp ?? internalMode;
  const [internalDates, setInternalDates] = useState<Date[]>([]);
  const selectedDates = controlledDates ?? internalDates;
  const setSelectedDates = useCallback(
    (dates: Date[]) => {
      if (!controlledDates) {
        setInternalDates(dates);
      }
      onDatesChange?.(dates);
    },
    [controlledDates, onDatesChange],
  );

  const handleModeChange = useCallback(
    (value: string) => {
      if (isSelectionMode(value)) {
        setInternalMode(value);
        setSelectedDates([]);
      }
    },
    [setSelectedDates],
  );

  const handleDayPress = useCallback(
    (date: Date) => {
      const next = isOutOfBounds(date, minDate, maxDate) ? null : nextSelection(mode, selectedDates, date, limit);
      if (next !== null) {
        setSelectedDates(next);
      }
    },
    [mode, selectedDates, setSelectedDates, minDate, maxDate, limit],
  );

  const selectionCapped = isSelectionCapped(mode, selectedDates.length, limit);
  return { mode, selectedDates, selectionCapped, handleModeChange, handleDayPress };
};

type CalendarPanelsProps = Pick<
  CalendarPanelProps,
  'selectedDates' | 'onDayPress' | 'mode' | 'minDate' | 'maxDate' | 'selectionCapped'
>;

/** One panel on narrow screens, a previous/current pair split by a divider on wide ones. */
const CalendarPanels = (props: CalendarPanelsProps) => {
  const { displayDate, setDisplayDate, navigateMonth } = useDateNavigation();
  // v5 `sm` = minWidth 640 (`gtSm` died with the v5 media map).
  const { sm: fullWidthMode } = useMedia();
  const { prevMonthDate, handleNavigate, handleSetDisplayForPrev } = useDualMonthNav({
    displayDate,
    setDisplayDate,
    navigateMonth,
  });

  if (!fullWidthMode) {
    return (
      <CalendarPanel
        {...props}
        displayDate={displayDate}
        onNavigateMonth={handleNavigate}
        onSetDisplayDate={setDisplayDate}
      />
    );
  }
  return (
    <>
      <CalendarPanel
        {...props}
        displayDate={prevMonthDate}
        onNavigateMonth={handleNavigate}
        onSetDisplayDate={handleSetDisplayForPrev}
        showNext={false}
      />
      <Separator vertical />
      <CalendarPanel
        {...props}
        displayDate={displayDate}
        onNavigateMonth={handleNavigate}
        onSetDisplayDate={setDisplayDate}
        showPrev={false}
      />
    </>
  );
};

export const Calendar = (props: CalendarProps) => {
  const {
    mode: modeProp,
    showTabs = true,
    selectedDates: controlledDates,
    onDatesChange,
    minDate,
    maxDate,
    limit = 10,
  } = props;
  const { knobProps } = useCalendarKnobs();
  const { mode, selectedDates, selectionCapped, handleModeChange, handleDayPress } = useCalendarSelection({
    modeProp,
    controlledDates,
    onDatesChange,
    minDate,
    maxDate,
    limit,
  });

  return (
    <YStack {...knobProps.gap}>
      {showTabs && (
        <CalendarModeTabs
          mode={mode}
          onModeChange={handleModeChange}
        />
      )}

      <View
        backgroundColor="$background"
        flexDirection="row"
        {...knobProps.gap}
        {...knobProps.panelPadding}
        {...knobProps.borderRadiusNested}
        borderWidth={knobProps.borderRadius.borderWidth || 1}
        borderColor={formCommonColors.divider}>
        <CalendarPanels
          selectedDates={selectedDates}
          onDayPress={handleDayPress}
          mode={mode}
          minDate={minDate}
          maxDate={maxDate}
          selectionCapped={selectionCapped}
        />
      </View>
    </YStack>
  );
};
