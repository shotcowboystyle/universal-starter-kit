import {
  CornersInIcon,
  CornersOutIcon,
  PauseIcon,
  PlayIcon,
  SpeakerHighIcon,
  SpeakerSlashIcon,
} from '@phosphor-icons/react';
import { flattenStateStyles } from '@repo/forms/shared/flat-states';
import { MIN_PRESS_TARGET, ensureKeyboardModalityTracking, useResolvedKnobs, transitionProps } from '@repo/theme';
import { useCallback, useEffect, useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SizableText, Theme, View, XStack, YStack, getTokens, getVariableValue } from 'tamagui';

import { componentColors } from '../component-colors';

import { seekBarKeyTarget } from './video-keys';

/** Overlay within the media stage (same tier as forms `zIndex.localTop`). */
const CHROME_Z_INDEX = 10;

export interface PlayerChromeProps {
  playing: boolean;
  currentTime: number;
  duration: number;
  muted: boolean;
  fullscreen: boolean;
  visible: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onToggleMuted: () => void;
  onToggleFullscreen: () => void;
  onHoverChange: (hovering: boolean) => void;
  onFocusChange: (focused: boolean) => void;
  onSeekingChange: (seeking: boolean) => void;
}

const padTwo = (n: number) => String(n).padStart(2, '0');

// oxlint-disable-next-line react-doctor/only-export-components -- pure formatter co-located with the chrome that renders it; unit-tested directly
export const formatPlayerTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${padTwo(m)}:${padTwo(s)}` : `${m}:${padTwo(s)}`;
};

/** House ink for glyphs painted with `currentColor`; Tamagui forwards `color` on stacks at runtime. */
const INHERIT_INK = { color: 'color12' } as const;

/** Tabular digits keep the clock from jittering as it ticks (web `style` passthrough). */
const TABULAR_NUMS = { style: { fontVariantNumeric: 'tabular-nums' } };

interface KeyEventLike {
  key?: string;
  preventDefault?: () => void;
  stopPropagation?: () => void;
}

const sizePxOf = (token: string): number | undefined => {
  const entry = Object.entries(getTokens().size).find(([name]) => name === token)?.[1];
  if (entry == null) {
    return undefined;
  }
  const value: unknown = getVariableValue(entry);
  return Number.isFinite(value) ? Number(value) : undefined;
};

const swallowEvent = (e: KeyEventLike) => {
  e.preventDefault?.();
  e.stopPropagation?.();
};

const activateOnKey = (e: KeyEventLike, action: () => void) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault?.();
    action();
  }
};

const ChromeButton = ({
  label,
  onPress,
  size,
  radius,
  children,
}: {
  label: string;
  onPress: () => void;
  size: number;
  radius: number;
  children: ReactNode;
}) => {
  const { control, knobProps } = useResolvedKnobs({ component: 'Video' });
  return (
    <View
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- cross-platform Tamagui View carrying a custom keyboard contract, not a DOM <button>
      role="button"
      aria-label={label}
      tabIndex={0}
      width={size}
      height={size}
      minWidth={MIN_PRESS_TARGET}
      minHeight={MIN_PRESS_TARGET}
      alignItems="center"
      justifyContent="center"
      cursor="pointer"
      {...INHERIT_INK}
      borderRadius={radius}
      backgroundColor="hover:color4"
      opacity="press:0.85"
      {...flattenStateStyles({ focusVisibleStyle: control.focusVisibleKnobProps })}
      {...transitionProps(knobProps.transition)}
      onKeyDown={(e: KeyEventLike) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.stopPropagation?.();
        }
        activateOnKey(e, onPress);
      }}
      onPress={(e: { stopPropagation?: () => void }) => {
        e.stopPropagation?.();
        onPress();
      }}>
      {children}
    </View>
  );
};

interface ScrubEvent {
  clientX?: number;
  currentTarget?: HTMLElement;
  stopPropagation?: () => void;
  preventDefault?: () => void;
}

/** Pointer-down on the bar: seek to the press, then follow the pointer until release. */
const startScrub = (
  e: ScrubEvent,
  seekAt: (clientX: number, target: HTMLElement) => void,
  onSeekingChange: (seeking: boolean) => void,
) => {
  swallowEvent(e);
  const target = e.currentTarget;
  if (target == null || e.clientX == null) {
    return;
  }
  onSeekingChange(true);
  seekAt(e.clientX, target);
  const move = (ev: PointerEvent) => {
    seekAt(ev.clientX, target);
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    onSeekingChange(false);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
};

/** Usable media length in seconds, or 0 while unknown (NaN / Infinity / non-positive). */
const seekableDuration = (duration: number): number => (duration > 0 && Number.isFinite(duration) ? duration : 0);

const playedRatio = (currentTime: number, max: number): number =>
  max > 0 ? Math.min(1, Math.max(0, currentTime / max)) : 0;

/** Track and thumb sizes; both grow while the pointer is over the bar. */
const seekGeometry = (hot: boolean) => {
  const size = hot ? 14 : 12;
  return { trackHeight: hot ? 6 : 4, thumb: { size, offset: -size / 2 } };
};

/** Seek time for a pointer at `clientX` over `rect`, or undefined when nothing can be sought. */
const seekTimeAt = (clientX: number, rect: { left: number; width: number }, max: number): number | undefined =>
  max > 0 && rect.width > 0 ? Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * max : undefined;

const SeekBar = ({
  currentTime,
  duration,
  onSeek,
  onSeekingChange,
  radius,
}: {
  currentTime: number;
  duration: number;
  onSeek: (time: number) => void;
  onSeekingChange: (seeking: boolean) => void;
  radius: number;
}) => {
  const { t } = useTranslation();
  const { control, knobProps } = useResolvedKnobs({ component: 'Video' });
  const [hot, setHot] = useState(false);
  const max = seekableDuration(duration);
  const ratio = playedRatio(currentTime, max);
  const { trackHeight, thumb } = seekGeometry(hot);

  const seekAt = useCallback(
    (clientX: number, target: HTMLElement) => {
      const time = seekTimeAt(clientX, target.getBoundingClientRect(), max);
      if (time !== undefined) {
        onSeek(time);
      }
    },
    [max, onSeek],
  );

  return (
    <YStack
      flex={1}
      height={MIN_PRESS_TARGET}
      justifyContent="center"
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- custom pointer/keyboard scrubber on a cross-platform Tamagui stack, not a DOM <input type=range>
      role="slider"
      aria-label={t('Seek')}
      aria-valuemin={0}
      aria-valuemax={Math.floor(max)}
      aria-valuenow={Math.floor(Number.isFinite(currentTime) ? currentTime : 0)}
      tabIndex={0}
      cursor="pointer"
      direction="ltr"
      {...flattenStateStyles({ focusVisibleStyle: control.focusVisibleKnobProps })}
      {...{
        onHoverIn: () => {
          setHot(true);
        },
        onHoverOut: () => {
          setHot(false);
        },
        onPointerDown: (e: ScrubEvent) => {
          startScrub(e, seekAt, onSeekingChange);
        },
        onKeyDown: (e: KeyEventLike) => {
          const next = seekBarKeyTarget(e.key, currentTime, max);
          if (next !== undefined) {
            swallowEvent(e);
            onSeek(next);
          }
        },
      }}>
      <YStack
        position="relative"
        width="100%"
        height={trackHeight}
        justifyContent="center">
        <YStack
          height="100%"
          width="100%"
          backgroundColor="color8"
          borderRadius={radius}
          overflow="hidden"
          {...transitionProps(knobProps.transition)}>
          <YStack
            height="100%"
            width={`${ratio * 100}%`}
            backgroundColor={componentColors.indicator.selected}
          />
        </YStack>
        <YStack
          position="absolute"
          top="50%"
          left={`${ratio * 100}%`}
          width={thumb.size}
          height={thumb.size}
          x={thumb.offset}
          y={thumb.offset}
          backgroundColor="color12"
          borderRadius={radius}
          pointerEvents="none"
        />
      </YStack>
    </YStack>
  );
};

/**
 * Overlay transport — YouTube / Media Chrome / AVKit layout: large paused
 * play, bottom bar (play · time · seek · duration · mute · fullscreen),
 * auto-hide while playing. Tokens only; dark theme so glyphs read over
 * any frame. Keyboard rings ride each control.
 */
type PhosphorIcon = ComponentType<{ size: number; color: string; weight: 'fill' | 'bold' }>;

/** A transport button that swaps label and glyph with its on/off state. */
const StateChromeButton = ({
  on,
  onLabel,
  offLabel,
  OnIcon,
  OffIcon,
  weight,
  glyph,
  size,
  radius,
  onPress,
}: {
  on: boolean;
  onLabel: string;
  offLabel: string;
  OnIcon: PhosphorIcon;
  OffIcon: PhosphorIcon;
  weight: 'fill' | 'bold';
  glyph: number;
  size: number;
  radius: number;
  onPress: () => void;
}) => {
  const Icon = on ? OnIcon : OffIcon;
  return (
    <ChromeButton
      label={on ? onLabel : offLabel}
      onPress={onPress}
      size={size}
      radius={radius}>
      <Icon
        size={glyph}
        color="currentColor"
        weight={weight}
      />
    </ChromeButton>
  );
};

const chromeMetrics = (knobProps: ReturnType<typeof useResolvedKnobs>['knobProps']) => {
  const sizePx = sizePxOf(knobProps.sizeToken) ?? MIN_PRESS_TARGET;
  const target = Math.max(sizePx, MIN_PRESS_TARGET);
  const centerToken = knobProps.density === 'compact' ? knobProps.sizeToken : '6';
  const centerPx = Math.max(target, sizePxOf(centerToken) ?? 64);
  return {
    target,
    glyph: Math.max(16, Math.round(sizePx / 2)),
    radius: knobProps.pointy ? 0 : 1000,
    centerPx,
    centerGlyph: Math.round(centerPx * 0.45),
  };
};

export const PlayerChrome = (allProps: PlayerChromeProps) => {
  const {
    playing,
    currentTime,
    duration,
    muted,
    fullscreen,
    visible,
    onTogglePlay,
    onSeek,
    onToggleMuted,
    onToggleFullscreen,
    onHoverChange,
    onFocusChange,
    onSeekingChange,
  } = allProps;
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs({ component: 'Video' });
  ensureKeyboardModalityTracking();

  useEffect(() => {
    ensureKeyboardModalityTracking();
  }, []);

  const { target, glyph, radius, centerPx, centerGlyph } = chromeMetrics(knobProps);

  return (
    <Theme name="dark">
      <YStack
        data-testid="video-chrome"
        position="absolute"
        top={0}
        right={0}
        bottom={0}
        left={0}
        zIndex={CHROME_Z_INDEX}
        opacity={visible ? 1 : 0}
        pointerEvents={visible ? 'box-none' : 'none'}
        justifyContent="space-between"
        // Web hover + focus-capture handlers Tamagui forwards at runtime; the
        // RN-flavored View prop type omits them.
        {...{
          onHoverIn: () => {
            onHoverChange(true);
          },
          onHoverOut: () => {
            onHoverChange(false);
          },
          onFocusCapture: () => {
            onFocusChange(true);
          },
          onBlurCapture: ({ currentTarget, nativeEvent }: { currentTarget?: unknown; nativeEvent?: unknown }) => {
            const next =
              // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the web blur event arrives untyped through the RN-flavored prop; this probes for relatedTarget
              typeof nativeEvent === 'object' && nativeEvent !== null && 'relatedTarget' in nativeEvent
                ? nativeEvent.relatedTarget
                : null;
            if (next instanceof Node && currentTarget instanceof Node && currentTarget.contains(next)) {
              return;
            }
            onFocusChange(false);
          },
        }}
        {...transitionProps(knobProps.transition)}>
        <YStack
          flex={1}
          alignItems="center"
          justifyContent="center"
          pointerEvents="none">
          {playing ? null : (
            <View pointerEvents="auto">
              <ChromeButton
                label={t('Play')}
                onPress={onTogglePlay}
                size={centerPx}
                radius={radius}>
                <YStack
                  width={centerPx}
                  height={centerPx}
                  alignItems="center"
                  justifyContent="center"
                  backgroundColor="color3"
                  borderRadius={radius}
                  {...INHERIT_INK}>
                  <PlayIcon
                    size={centerGlyph}
                    color="currentColor"
                    weight="fill"
                  />
                </YStack>
              </ChromeButton>
            </View>
          )}
        </YStack>

        <YStack
          pointerEvents="auto"
          position="relative">
          <YStack
            position="absolute"
            top={0}
            right={0}
            bottom={0}
            left={0}
            backgroundColor="color1"
            opacity={0.72}
            pointerEvents="none"
          />
          <XStack
            {...knobProps.panelPadding}
            {...knobProps.gap}
            alignItems="center"
            position="relative">
            <StateChromeButton
              on={playing}
              onLabel={t('Pause')}
              offLabel={t('Play')}
              OnIcon={PauseIcon}
              OffIcon={PlayIcon}
              weight="fill"
              glyph={glyph}
              size={target}
              radius={radius}
              onPress={onTogglePlay}
            />
            <SizableText
              {...knobProps.label}
              color="color12"
              minWidth={36}
              textAlign="right"
              {...TABULAR_NUMS}>
              {formatPlayerTime(currentTime)}
            </SizableText>
            <SeekBar
              currentTime={currentTime}
              duration={duration}
              onSeek={onSeek}
              onSeekingChange={onSeekingChange}
              radius={radius}
            />
            <SizableText
              {...knobProps.label}
              color="color12"
              minWidth={36}
              {...TABULAR_NUMS}>
              {formatPlayerTime(duration)}
            </SizableText>
            <StateChromeButton
              on={muted}
              onLabel={t('Unmute')}
              offLabel={t('Mute')}
              OnIcon={SpeakerSlashIcon}
              OffIcon={SpeakerHighIcon}
              weight="bold"
              glyph={glyph}
              size={target}
              radius={radius}
              onPress={onToggleMuted}
            />
            <StateChromeButton
              on={fullscreen}
              onLabel={t('Exit fullscreen')}
              offLabel={t('Enter fullscreen')}
              OnIcon={CornersInIcon}
              OffIcon={CornersOutIcon}
              weight="bold"
              glyph={glyph}
              size={target}
              radius={radius}
              onPress={onToggleFullscreen}
            />
          </XStack>
        </YStack>
      </YStack>
    </Theme>
  );
};
