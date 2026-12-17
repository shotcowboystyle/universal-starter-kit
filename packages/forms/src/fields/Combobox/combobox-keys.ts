/** Next active index for j/k and arrow navigation, wrapping at both ends. */
export const stepActiveIndex = (previous: number | null, isDown: boolean, total: number): number => {
  if (isDown) {
    const next = previous == null ? 0 : previous + 1;
    return next >= total ? 0 : next;
  }
  const next = previous == null ? total - 1 : previous - 1;
  return next < 0 ? total - 1 : next;
};

export type NavKeyAction = 'down' | 'up' | 'home' | 'end';

const NAV_KEY_ACTIONS = new Map<string, NavKeyAction>([
  ['ArrowDown', 'down'],
  ['j', 'down'],
  ['ArrowUp', 'up'],
  ['k', 'up'],
  ['Home', 'home'],
  ['End', 'end'],
]);

/** Which highlight movement a key asks for, if any. */
export const navKeyAction = (key: string): NavKeyAction | undefined => NAV_KEY_ACTIONS.get(key);

/** The highlight an Home/End key jumps to. */
export const edgeIndex = (action: 'home' | 'end', total: number): number =>
  action === 'home' ? 0 : Math.max(0, total - 1);

export interface CommitInput {
  key: string;
  activeIndex: number | null;
  optionCount: number;
  showCreateOption: boolean;
  multiple: boolean | undefined;
  /** Floating panel only: a multi-select Enter after at least one pick just closes. */
  hasSelectedSinceOpen: boolean;
}

export type CommitDecision = { type: 'create' } | { type: 'close' } | { type: 'select'; index: number; close: boolean };

/** What Enter/Space does on the highlighted row: create, close, or pick it (closing unless a multi-select Space). */
export const commitDecision = ({
  key,
  activeIndex,
  optionCount,
  showCreateOption,
  multiple,
  hasSelectedSinceOpen,
}: CommitInput): CommitDecision => {
  const createIndex = showCreateOption ? optionCount : -1;
  if (showCreateOption && activeIndex === createIndex) {
    return { type: 'create' };
  }
  if (key === 'Enter' && multiple === true && hasSelectedSinceOpen) {
    return { type: 'close' };
  }
  const hasRow = activeIndex != null && activeIndex >= 0 && activeIndex < optionCount;
  if (!hasRow) {
    return { type: 'close' };
  }
  return { type: 'select', index: activeIndex, close: key === 'Enter' || multiple !== true };
};

const VIM_KEY_ACTIONS = new Map<string, 'down' | 'up'>([
  ['j', 'down'],
  ['k', 'up'],
]);

/** The j/k vim aliases for down/up; undefined for every other key. */
export const vimKeyAction = (key: string): 'down' | 'up' | undefined => VIM_KEY_ACTIONS.get(key);

/** Enter and Space commit the highlighted row. */
export const isCommitKey = (key: string): boolean => key === 'Enter' || key === ' ';
