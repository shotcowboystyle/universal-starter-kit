import { zIndex } from '@repo/forms';
import {
  keyboardFocusRingProps,
  radiusClassProps,
  useReadableTextOn,
  useResolvedKnobs,
  wasKeyboardFocus,
} from '@repo/theme';
import type { KnobProps } from '@repo/theme';
import { useEffect, useState } from 'react';
import { Text, XStack, YStack, isWeb } from 'tamagui';
import type { TransitionProp } from 'tamagui';

import { useDirection } from '../hooks/use-direction';

import { minutesOfDay, minutesToY } from './calendar-math';
import type { DragGhostState, SettleGhostState } from './calendar-shared';
import { ACCENT_BACKGROUND, ACCENT_COLOR, LIFT_SHADOW, eventChipTextColor } from './calendar-style';
import type { NestedControlBox } from './calendar-style';
import { webOnlyProps } from './dom-interop';
import { orDefault } from './guards';

const dayNumberColor = ({
  today,
  inMonth,
  onAccent,
  mutedInk,
}: {
  today: boolean;
  inMonth: boolean;
  onAccent: string | undefined;
  mutedInk: string;
}): string => {
  if (today) {
    return onAccent ?? ACCENT_COLOR;
  }
  return inMonth ? '$color' : mutedInk;
};

type NestedLabel = KnobProps['label'];

/**
 * Compact day-number disc (Apple / Polaris / FullCalendar): nestedControl
 * box below the 44px floor, label type (never sizeToken-as-font), today =
 * fill, keyboard focus = ring on this disc only.
 */
export const DayNumberDisc = ({
  date,
  today,
  inMonth,
  focused,
  onAccent,
  nestedPx,
  nestedHitSlop,
  nestedBox,
  label,
}: {
  date: Date;
  today: boolean;
  inMonth: boolean;
  focused: boolean;
  onAccent?: string;
  nestedPx: number;
  nestedHitSlop: { top: number; bottom: number; left: number; right: number };
  nestedBox: NestedControlBox;
  label: NestedLabel;
}) => {
  const { knobProps } = useResolvedKnobs();
  return (
    <YStack
      {...nestedBox}
      flexShrink={0}
      borderRadius={nestedPx / 2}
      {...radiusClassProps('R-PILL', 'Calendar today marker')}
      alignItems="center"
      justifyContent="center"
      backgroundColor={today ? ACCENT_BACKGROUND : 'transparent'}
      hitSlop={nestedHitSlop}
      {...(focused && wasKeyboardFocus() ? keyboardFocusRingProps : { outlineWidth: 0 })}
      {...(today && { 'data-calendar-today': 'true' })}
      {...{
        'data-nested-px': nestedPx,
        'data-calendar-day-disc': 'true',
      }}>
      <Text
        {...label}
        fontWeight={today ? '700' : label.fontWeight}
        color={dayNumberColor({ today, inMonth, onAccent, mutedInk: knobProps.textAccentColor })}
        textAlign="center">
        {date.getDate()}
      </Text>
    </YStack>
  );
};

// ---------------------------------------------------------------------------
// Now indicator (week/day time grid)
// ---------------------------------------------------------------------------

export const NowIndicator = ({ hourHeight }: { hourHeight: number }) => {
  const [now, setNow] = useState(() => new Date());
  // The dot anchors the line's inline START (the hour-gutter side): a
  // JS-positioned physical inset, mirrored via the direction source.
  const isRTL = useDirection() === 'rtl';
  useEffect(() => {
    const id = setInterval(() => {
      setNow(new Date());
    }, 60_000);
    return () => {
      clearInterval(id);
    };
  }, []);
  const y = minutesToY(minutesOfDay(now), hourHeight);
  return (
    <XStack
      position="absolute"
      left={0}
      right={0}
      top={y - 1}
      height={2}
      backgroundColor="$accentBackground"
      pointerEvents="none"
      zIndex={3}
      {...{ 'data-calendar-now': 'true' }}>
      <YStack
        {...radiusClassProps('R-PILL', 'Calendar now-marker dot')}
        position="absolute"
        {...(isRTL ? { right: -3 } : { left: -3 })}
        top={-3}
        width={8}
        height={8}
        borderRadius={4}
        backgroundColor="$accentBackground"
      />
    </XStack>
  );
};

// ---------------------------------------------------------------------------
// FLIP-settle ghost (drop / cancel tween back)
// ---------------------------------------------------------------------------

export const SettleGhost = ({
  settle,
  transition,
  borderRadius,
  onDone,
}: {
  settle: SettleGhostState;
  transition: TransitionProp | undefined;
  borderRadius: KnobProps['borderRadius'];
  onDone: () => void;
}) => {
  const onAccent = useReadableTextOn(ACCENT_BACKGROUND);
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    // Double rAF so the ghost paints at `from` before the tween retargets it
    // (the drop is a discrete jump — it animates).
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setMoved(true);
      });
    });
    const timer = setTimeout(onDone, 480);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      clearTimeout(timer);
    };
  }, [onDone]);
  return (
    <YStack
      pointerEvents="none"
      {...borderRadius}
      backgroundColor={orDefault(settle.color, ACCENT_BACKGROUND)}
      padding="$1"
      transition={transition}
      x={moved ? settle.to.x - settle.from.x : 0}
      y={moved ? settle.to.y - settle.from.y : 0}
      scale={moved ? 1 : 1.03}
      opacity={moved ? 0.6 : 0.95}
      {...{ 'data-calendar-settle-ghost': 'true' }}
      {...webOnlyProps({
        style: {
          position: 'fixed',
          left: settle.from.x,
          top: settle.from.y,
          zIndex: zIndex.sheet,
          maxWidth: 220,
          boxShadow: LIFT_SHADOW,
        },
      })}>
      <Text
        fontSize="$2"
        numberOfLines={1}
        color={eventChipTextColor(settle.color, onAccent)}>
        {settle.title}
      </Text>
    </YStack>
  );
};

/** Drag ghost following the pointer / finger (lifted: shadow + scale). */
export const DragGhost = ({
  ghost,
  onAccent,
  borderRadius,
}: {
  ghost: DragGhostState;
  onAccent: string | undefined;
  borderRadius: KnobProps['borderRadius'];
}) => (
  <YStack
    pointerEvents="none"
    {...borderRadius}
    backgroundColor={orDefault(ghost.event.color, ACCENT_BACKGROUND)}
    padding="$1"
    opacity={0.95}
    scale={1.03}
    {...{ 'data-calendar-drag-ghost': true }}
    {...(isWeb
      ? webOnlyProps({
          style: {
            position: 'fixed',
            left: ghost.x + 12,
            top: ghost.y + 12,
            // Sheet tier (Axiom 14): the ghost tracks the pointer
            // above page content and sticky chrome.
            zIndex: zIndex.sheet,
            maxWidth: 220,
            boxShadow: LIFT_SHADOW,
          },
        })
      : {
          position: 'absolute',
          left: ghost.x,
          top: ghost.y,
          zIndex: zIndex.sheet,
          maxWidth: 220,
          shadowColor: '$shadowColor',
          shadowOffset: { width: 0, height: 6 },
          shadowRadius: 12,
          shadowOpacity: 0.3,
          elevation: 8,
        })}>
    <Text
      fontSize="$2"
      numberOfLines={1}
      color={eventChipTextColor(ghost.event.color, onAccent)}>
      {ghost.event.title}
    </Text>
  </YStack>
);
