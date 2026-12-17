import { useResolvedKnobs } from '@repo/theme';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { YStack } from 'tamagui';
import type { TamaguiElement } from 'tamagui';

import { PlayerChrome } from './PlayerChrome';
import type { VideoProps } from './types';
import { stageKeyAction } from './video-keys';
import type { StageKeyAction } from './video-keys';
import { VideoCaption, VideoFrame, mediaTileFrameProps } from './VideoFrame';

export type { VideoProps } from './types';

const HIDE_MS = 2500;

type VideoHost = Element | TamaguiElement;

const asVideoElement = (node: VideoHost | null): HTMLVideoElement | null => {
  if (node === null || typeof HTMLVideoElement === 'undefined') {
    return null;
  }
  if (node instanceof HTMLVideoElement) {
    return node;
  }
  if (node instanceof Element) {
    return node.querySelector('video');
  }
  const host: unknown = 'host' in node ? node.host : null;
  return host instanceof Element ? asVideoElement(host) : null;
};

const isStageFullscreen = (stage: HTMLElement | null): boolean => {
  if (!stage || typeof document === 'undefined') {
    return false;
  }
  // SAFETY: `webkitFullscreenElement` is an optional vendor member absent from lib.dom; the intersection only adds it as optional.
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return document.fullscreenElement === stage || doc.webkitFullscreenElement === stage;
};

type VendorDocument = Document & { webkitExitFullscreen?: () => Promise<void> | void };
type VendorStage = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

const exitFullscreen = async () => {
  // SAFETY: the webkit-prefixed members are optional vendor extensions absent from lib.dom.
  const doc = document as VendorDocument;
  await ('exitFullscreen' in document ? document.exitFullscreen() : doc.webkitExitFullscreen?.());
};

const requestFullscreen = async (stage: HTMLElement) => {
  // SAFETY: `webkitRequestFullscreen` is an optional vendor extension absent from lib.dom.
  const el = stage as VendorStage;
  await ('requestFullscreen' in stage ? stage.requestFullscreen() : el.webkitRequestFullscreen?.());
};

const toggleStageFullscreen = async (stage: HTMLElement | null) => {
  if (!stage || typeof document === 'undefined') {
    return;
  }
  await (isStageFullscreen(stage) ? exitFullscreen() : requestFullscreen(stage));
};

/** Autoplay-policy and interrupted-play rejections are expected; playback state follows the media events. */
const ignoreRejection = async (pending: Promise<void> | undefined) => {
  try {
    await pending;
  } catch {
    // Safe to continue: a refused play()/fullscreen request leaves the UI in its current valid state.
  }
};

interface MediaSetters {
  setPlaying: (playing: boolean) => void;
  setCurrentTime: (time: number) => void;
  setDuration: (duration: number) => void;
  setMuted: (muted: boolean) => void;
}

const syncMediaElement = (el: HTMLVideoElement, { muted, loop }: { muted: boolean; loop: boolean }) => {
  el.muted = muted;
  el.loop = loop;
};

/** Mirror the media element's state into React state; returns the unbind function. */
const bindMediaListeners = (
  el: HTMLVideoElement,
  { setPlaying, setCurrentTime, setDuration, setMuted }: MediaSetters,
) => {
  const onPlay = () => {
    setPlaying(true);
  };
  const onPause = () => {
    setPlaying(false);
  };
  const onTime = () => {
    setCurrentTime(el.currentTime || 0);
  };
  const onMeta = () => {
    setDuration(Number.isFinite(el.duration) ? el.duration : 0);
  };
  const onVolume = () => {
    setMuted(el.muted);
  };
  el.addEventListener('play', onPlay);
  el.addEventListener('pause', onPause);
  el.addEventListener('timeupdate', onTime);
  el.addEventListener('loadedmetadata', onMeta);
  el.addEventListener('durationchange', onMeta);
  el.addEventListener('volumechange', onVolume);
  setPlaying(!el.paused);
  onTime();
  onMeta();
  return () => {
    el.removeEventListener('play', onPlay);
    el.removeEventListener('pause', onPause);
    el.removeEventListener('timeupdate', onTime);
    el.removeEventListener('loadedmetadata', onMeta);
    el.removeEventListener('durationchange', onMeta);
    el.removeEventListener('volumechange', onVolume);
  };
};

/** Chrome stays held visible for HIDE_MS after each interaction while playing. */
const useAutoHideChrome = (controls: boolean, playing: boolean) => {
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [held, setHeld] = useState(true);

  const clearHide = useCallback(() => {
    if (hideTimer.current !== null) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }, []);

  const armHide = useCallback(() => {
    clearHide();
    hideTimer.current = setTimeout(() => {
      setHeld(false);
    }, HIDE_MS);
  }, [clearHide]);

  const bumpChrome = useCallback(() => {
    setHeld(true);
    armHide();
  }, [armHide]);

  // Paused chrome is always visible, so `held` needs no reset there: it is re-held when playback (with controls) starts.
  const active = controls && playing;
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (active) {
      setHeld(true);
    }
  }

  useEffect(() => {
    if (active) {
      armHide();
    } else {
      clearHide();
    }
    return clearHide;
  }, [active, armHide, clearHide]);

  return { held, bumpChrome };
};

interface VideoActions {
  togglePlay: () => void;
  onSeek: (time: number) => void;
  toggleMuted: () => void;
  toggleFullscreen: () => void;
}

/** Imperative transport over the web `<video>`: play, seek, mute, fullscreen. */
const useVideoActions = (
  videoRef: RefObject<HTMLVideoElement | null>,
  stageRef: RefObject<TamaguiElement | null>,
  setCurrentTime: (time: number) => void,
  setMuted: (muted: boolean) => void,
  bumpChrome: () => void,
): VideoActions => {
  const togglePlay = useCallback(() => {
    const el = videoRef.current;
    if (!el) {
      return;
    }
    bumpChrome();
    if (el.paused) {
      void ignoreRejection(el.play());
    } else {
      el.pause();
    }
  }, [bumpChrome, videoRef]);

  const onSeek = useCallback(
    (time: number) => {
      const el = videoRef.current;
      if (!el || !Number.isFinite(time)) {
        return;
      }
      el.currentTime = time;
      setCurrentTime(time);
    },
    [setCurrentTime, videoRef],
  );

  const toggleMuted = useCallback(() => {
    const el = videoRef.current;
    if (!el) {
      return;
    }
    el.muted = !el.muted;
    setMuted(el.muted);
  }, [setMuted, videoRef]);

  const toggleFullscreen = useCallback(() => {
    const node = stageRef.current;
    const stage = node instanceof HTMLElement ? node : (asVideoElement(node)?.parentElement ?? null);
    void ignoreRejection(toggleStageFullscreen(stage));
  }, [stageRef]);

  return { togglePlay, onSeek, toggleMuted, toggleFullscreen };
};

interface StageKeyEvent {
  key?: string;
  preventDefault?: () => void;
  target?: EventTarget | null;
  currentTarget?: EventTarget | null;
}

const runStageAction = (
  action: StageKeyAction,
  { togglePlay, onSeek, toggleMuted, toggleFullscreen }: VideoActions,
) => {
  if (action.type === 'seek') {
    onSeek(action.time);
    return;
  }
  const commands = { togglePlay, toggleMuted, toggleFullscreen };
  commands[action.command]();
};

/** Keyboard transport on the stage (YouTube / Media Chrome bindings). */
const useStageKeyDown = (controls: boolean, videoRef: RefObject<HTMLVideoElement | null>, actions: VideoActions) =>
  useCallback(
    (e: StageKeyEvent) => {
      const action = stageKeyAction(e, videoRef.current, controls);
      if (action) {
        e.preventDefault?.();
        runStageAction(action, actions);
      }
    },
    [actions, controls, videoRef],
  );

/** Mirror the media element's state into React state, and track fullscreen changes. */
const useMediaState = (
  src: string,
  loop: boolean,
  mutedProp: boolean,
  autoPlay: boolean,
  videoRef: RefObject<HTMLVideoElement | null>,
  stageRef: RefObject<TamaguiElement | null>,
) => {
  const [playing, setPlaying] = useState(autoPlay);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(mutedProp);
  const [fullscreen, setFullscreen] = useState(false);

  const [seenMutedProp, setSeenMutedProp] = useState(mutedProp);
  if (seenMutedProp !== mutedProp) {
    setSeenMutedProp(mutedProp);
    setMuted(mutedProp);
  }

  useEffect(() => {
    const el = src === '' ? null : (videoRef.current ?? asVideoElement(stageRef.current));
    videoRef.current = el;
    if (el) {
      syncMediaElement(el, { muted, loop });
    }
    return el ? bindMediaListeners(el, { setPlaying, setCurrentTime, setDuration, setMuted }) : undefined;
  }, [src, loop, muted, videoRef, stageRef]);

  useEffect(() => {
    const stage = src !== '' && stageRef.current instanceof HTMLElement ? stageRef.current : null;
    const host = stage?.querySelector('video')?.parentElement ?? stage;
    const onFs = () => {
      setFullscreen(isStageFullscreen(host));
    };
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
    };
  }, [src, stageRef]);

  return { playing, currentTime, duration, muted, fullscreen, setCurrentTime, setMuted };
};

/** Everything the web player needs: refs, media state, chrome visibility and the transport actions. */
const useVideoController = ({
  src,
  autoPlay,
  loop,
  mutedProp,
  controls,
}: {
  src: string;
  autoPlay: boolean;
  loop: boolean;
  mutedProp: boolean;
  controls: boolean;
}) => {
  const stageRef = useRef<TamaguiElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const media = useMediaState(src, loop, mutedProp, autoPlay, videoRef, stageRef);
  const { playing, setCurrentTime, setMuted } = media;
  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const [seeking, setSeeking] = useState(false);

  const { held, bumpChrome } = useAutoHideChrome(controls, playing);
  const engaged = hovering || focused || seeking || held;
  const chromeVisible = controls && (!playing || engaged);

  const actions = useVideoActions(videoRef, stageRef, setCurrentTime, setMuted, bumpChrome);
  const onStageKeyDown = useStageKeyDown(controls, videoRef, actions);

  return {
    stageRef,
    videoRef,
    media,
    chromeVisible,
    bumpChrome,
    actions,
    onStageKeyDown,
    chromeHandlers: { onHoverChange: setHovering, onFocusChange: setFocused, onSeekingChange: setSeeking },
  };
};

type VideoController = ReturnType<typeof useVideoController>;

interface VideoStageProps {
  player: VideoController;
  knobProps: ReturnType<typeof useResolvedKnobs>['knobProps'];
  src: string;
  autoPlay: boolean;
  loop: boolean;
  controls: boolean;
  poster: string | undefined;
  title: string | undefined;
}

const VideoStage = ({ player, knobProps, src, autoPlay, loop, controls, poster, title }: VideoStageProps) => {
  const { t } = useTranslation();
  const { stageRef, videoRef, media, chromeVisible, bumpChrome, actions, onStageKeyDown, chromeHandlers } = player;
  const {
    togglePlay: handleTogglePlay,
    onSeek: handleSeek,
    toggleMuted: handleToggleMuted,
    toggleFullscreen: handleToggleFullscreen,
  } = actions;
  return (
    <YStack
      ref={stageRef}
      position="relative"
      overflow="hidden"
      width="100%"
      aspectRatio={16 / 9}
      {...mediaTileFrameProps(knobProps)}
      cursor={controls ? 'pointer' : undefined}
      role={controls ? 'region' : undefined}
      aria-label={title ?? t('Video player')}
      tabIndex={controls ? 0 : undefined}
      {...{
        onKeyDown: onStageKeyDown,
        onPointerMove: controls ? bumpChrome : undefined,
      }}
      onPress={controls ? handleTogglePlay : undefined}>
      <YStack
        render="video"
        ref={(node: TamaguiElement | null) => {
          videoRef.current = asVideoElement(node);
        }}
        // @ts-expect-error HTML video attributes via render prop
        src={src}
        autoPlay={autoPlay}
        playsInline
        muted={media.muted}
        loop={loop}
        poster={poster}
        preload="metadata"
        aria-label={title}
        width="100%"
        height="100%"
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          objectFit: 'contain',
        }}
      />
      {controls ? (
        <PlayerChrome
          playing={media.playing}
          currentTime={media.currentTime}
          duration={media.duration}
          muted={media.muted}
          fullscreen={media.fullscreen}
          visible={chromeVisible}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onToggleMuted={handleToggleMuted}
          onToggleFullscreen={handleToggleFullscreen}
          {...chromeHandlers}
        />
      ) : null}
    </YStack>
  );
};

/**
 * General-purpose video surface for desk / docs (gallery Video).
 * Web uses a native `<video>` with house overlay chrome (YouTube / Media
 * Chrome / AVKit transport). Native playback lives in `index.native.tsx`
 * behind an optional `expo-video` peer so web-only consumers stay light.
 */
export const Video = (allProps: VideoProps) => {
  const {
    src,
    children,
    muted: mutedProp = false,
    autoPlay = false,
    controls = true,
    loop = false,
    poster,
    title,
    compact,
    ...props
  } = allProps;
  const { knobProps } = useResolvedKnobs({ component: 'Video', compact });
  const player = useVideoController({ src, autoPlay, loop, mutedProp, controls });

  return (
    <VideoFrame
      render="figure"
      marginHorizontal={0}
      marginVertical={knobProps.gapLg.gap}
      {...knobProps.gap}
      {...props}>
      {src ? (
        <VideoStage
          player={player}
          knobProps={knobProps}
          src={src}
          autoPlay={autoPlay}
          loop={loop}
          controls={controls}
          poster={poster}
          title={title}
        />
      ) : (
        <YStack
          overflow="hidden"
          width="100%"
          aspectRatio={16 / 9}
          {...mediaTileFrameProps(knobProps)}
          justifyContent="center"
          alignItems="center"
        />
      )}
      {children == null ? null : <VideoCaption>{children}</VideoCaption>}
    </VideoFrame>
  );
};
