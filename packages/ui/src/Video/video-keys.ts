/** Pure keyboard rules for the video stage and the seek bar (no React, unit-testable). */

type StageCommand = 'togglePlay' | 'toggleMuted' | 'toggleFullscreen';

const SEEK_STEP_SECONDS = 5;

const RUN_KEYS = new Map<string, StageCommand>([
  [' ', 'togglePlay'],
  ['k', 'togglePlay'],
  ['K', 'togglePlay'],
  ['m', 'toggleMuted'],
  ['M', 'toggleMuted'],
  ['f', 'toggleFullscreen'],
  ['F', 'toggleFullscreen'],
]);

const SEEK_KEYS = new Map<string, (position: number, duration: number) => number>([
  ['ArrowLeft', (position) => Math.max(0, position - SEEK_STEP_SECONDS)],
  ['ArrowRight', (position, duration) => Math.min(duration, position + SEEK_STEP_SECONDS)],
  ['Home', () => 0],
  ['End', (_position, duration) => duration],
]);

export type StageKeyAction = { type: 'seek'; time: number } | { type: 'run'; command: StageCommand };

interface StageKeyEvent {
  key?: string;
  target?: EventTarget | null;
  currentTarget?: EventTarget | null;
}

/** A press that lands on a nested control (slider / button) belongs to that control. */
const isNestedControl = ({ target, currentTarget }: StageKeyEvent): boolean =>
  target instanceof Element &&
  target !== currentTarget &&
  target.closest("[role='slider'], [role='button'], button") !== null;

/**
 * What a key press on the stage does: `undefined` leaves the key alone (no
 * controls, no media element, a nested control owns it, or an unmapped key).
 */
export const stageKeyAction = (
  event: StageKeyEvent,
  media: { currentTime: number; duration: number } | null,
  controls: boolean,
): StageKeyAction | undefined => {
  if (!controls || !media || isNestedControl(event)) {
    return undefined;
  }
  const key = event.key ?? '';
  const command = RUN_KEYS.get(key);
  if (command) {
    return { type: 'run', command };
  }
  const time = SEEK_KEYS.get(key)?.(media.currentTime || 0, media.duration || 0);
  return time === undefined ? undefined : { type: 'seek', time };
};

const SEEK_BAR_TARGETS = new Map<string, (current: number, max: number, step: number) => number>([
  ['ArrowLeft', (current, _max, step) => Math.max(0, current - step)],
  ['ArrowDown', (current, _max, step) => Math.max(0, current - step)],
  ['ArrowRight', (current, max, step) => Math.min(max, current + step)],
  ['ArrowUp', (current, max, step) => Math.min(max, current + step)],
  ['Home', () => 0],
  ['End', (_current, max) => max],
]);

const seekStep = (max: number) => (max < 15 ? 1 : 5);

/** Seek-bar slider keys: arrows step (1s for short media, else 5s), Home / End jump. */
export const seekBarKeyTarget = (key: string | undefined, currentTime: number, max: number): number | undefined =>
  max > 0 ? SEEK_BAR_TARGETS.get(key ?? '')?.(currentTime, max, seekStep(max)) : undefined;
