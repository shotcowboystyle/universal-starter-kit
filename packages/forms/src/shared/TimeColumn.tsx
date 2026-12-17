import { useResolvedKnobs } from '@repo/theme';
import { useCallback, useMemo } from 'react';
import { View } from 'tamagui';

import { Wheel } from '../Wheel';
import type { WheelHighlightEdges } from '../Wheel';

import { t } from './t';
import { to24Hour } from './to-24-hour';

export type TimeFormat = '12h' | '24h';

// oxlint-disable-next-line react-doctor/only-export-components -- generateRange is a public helper shared with other pickers; moving it would change import paths
export const generateRange = (min: number, max: number, step = 1): number[] => {
  const result: number[] = [];
  const size = Math.max(1, step);
  for (let i = min; i <= max; i += size) {
    result.push(i);
  }
  return result;
};

const pad2 = (n: number): string => String(n).padStart(2, '0');

interface Hour12 {
  h: number;
  period: 'AM' | 'PM';
}

const to12Hour = (h24: number): Hour12 => ({
  h: h24 % 12 === 0 ? 12 : h24 % 12,
  period: h24 >= 12 ? 'PM' : 'AM',
});

const HOUR_ITEMS_24 = generateRange(0, 23).map((h) => ({ value: h, label: pad2(h) }));
const HOUR_ITEMS_12 = generateRange(1, 12).map((h) => ({ value: h, label: String(h) }));
const SECOND_ITEMS = generateRange(0, 59).map((s) => ({ value: s, label: pad2(s) }));
const PERIOD_ITEMS = (['AM', 'PM'] as const).map((p) => ({ value: p, label: p }));

/** The hour column's items, shown value, and how a picked value maps back to 24h. */
const hourColumn = (timeFormat: TimeFormat, hour24: number) => {
  if (timeFormat === '24h') {
    return { items: HOUR_ITEMS_24, value: hour24, toHour24: (next: number) => next };
  }
  const { h, period } = to12Hour(hour24);
  return { items: HOUR_ITEMS_12, value: h, toHour24: (next: number) => to24Hour(next, period) };
};

const columnEdge = (index: number, count: number): WheelHighlightEdges => {
  if (count <= 1) {
    return 'all';
  }
  if (index === 0) {
    return 'start';
  }
  if (index === count - 1) {
    return 'end';
  }
  return 'none';
};

export interface TimeWheelsProps {
  hour24: number;
  minute: number;
  second: number;
  timeFormat: TimeFormat;
  minuteStep: number;
  showSeconds: boolean;
  onChange: (hour24: number, minute: number, second: number) => void;
}

/**
 * iOS UIPickerView-style hour / minute / (second) / AM-PM columns.
 * Hours and minutes loop; AM/PM does not.
 */
export const TimeWheels = ({
  hour24,
  minute,
  second,
  timeFormat,
  minuteStep,
  showSeconds,
  onChange,
}: TimeWheelsProps) => {
  const { knobProps } = useResolvedKnobs({ compact: true });
  const itemHeight = knobProps.nestedControl.px;
  const minutes = useMemo(() => generateRange(0, 59, minuteStep), [minuteStep]);
  const { h: hour12, period } = to12Hour(hour24);
  const hour = hourColumn(timeFormat, hour24);
  const showPeriod = timeFormat === '12h';
  const columnCount = 2 + (showSeconds ? 1 : 0) + (showPeriod ? 1 : 0);

  const emit = useCallback(
    (h: number, m: number, s: number) => {
      onChange(h, m, s);
    },
    [onChange],
  );

  const hourEdge = columnEdge(0, columnCount);
  const minuteEdge = columnEdge(1, columnCount);
  const secondEdge = showSeconds ? columnEdge(2, columnCount) : 'none';
  const periodColumn = showSeconds ? 3 : 2;
  const periodEdge = showPeriod ? columnEdge(periodColumn, columnCount) : 'none';

  return (
    <View
      flexDirection="row"
      width="100%"
      alignItems="stretch"
      justifyContent="center"
      data-testid="time-picker-wheels">
      <Wheel
        items={hour.items}
        value={hour.value}
        onChange={(next) => {
          emit(hour.toHour24(next), minute, second);
        }}
        loop
        visibleItems={5}
        itemHeight={itemHeight}
        flex={1}
        highlightEdges={hourEdge}
        aria-label={t('Hour')}
      />
      <Wheel
        items={minutes.map((m) => ({ value: m, label: pad2(m) }))}
        value={minutes.includes(minute) ? minute : (minutes[0] ?? 0)}
        onChange={(next) => {
          emit(hour24, next, second);
        }}
        loop
        visibleItems={5}
        itemHeight={itemHeight}
        flex={1}
        highlightEdges={minuteEdge}
        aria-label={t('Min')}
      />
      {showSeconds ? (
        <Wheel
          items={SECOND_ITEMS}
          value={second}
          onChange={(next) => {
            emit(hour24, minute, next);
          }}
          loop
          visibleItems={5}
          itemHeight={itemHeight}
          flex={1}
          highlightEdges={secondEdge}
          aria-label={t('Sec')}
        />
      ) : null}
      {showPeriod ? (
        <Wheel
          items={PERIOD_ITEMS}
          value={period}
          onChange={(next) => {
            emit(to24Hour(hour12, next), minute, second);
          }}
          loop={false}
          visibleItems={5}
          itemHeight={itemHeight}
          flex={1}
          highlightEdges={periodEdge}
          aria-label={t('AM/PM')}
        />
      ) : null}
    </View>
  );
};
