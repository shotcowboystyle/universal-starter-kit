/** Pure keyboard / selection rules for the Tags field (no React, unit-testable). */

export type TagKeyAction = 'down' | 'up' | 'enter' | 'escape' | 'remove-last' | 'add-typed' | 'none';

const SIMPLE_KEY_ACTIONS = new Map<string, TagKeyAction>([
  ['ArrowDown', 'down'],
  ['ArrowUp', 'up'],
  ['Enter', 'enter'],
  ['Escape', 'escape'],
]);

interface TagKeyInput {
  key: string;
  /** IME composition in progress: keys belong to the IME, not the field. */
  composing: boolean;
  inputValue: string;
  trimmedInput: string;
  canBackspaceRemove: boolean;
}

/** Maps a keydown in the tag input to the action it triggers; `none` leaves the event alone. */
export const resolveTagKey = ({
  key,
  composing,
  inputValue,
  trimmedInput,
  canBackspaceRemove,
}: TagKeyInput): TagKeyAction => {
  if (composing) {
    return 'none';
  }
  const simple = SIMPLE_KEY_ACTIONS.get(key);
  if (simple !== undefined) {
    return simple;
  }
  if (key === 'Backspace' && !inputValue && canBackspaceRemove) {
    return 'remove-last';
  }
  return key === ',' && trimmedInput ? 'add-typed' : 'none';
};

/** Next highlighted row when stepping through `count` options; -1 means no highlight. */
export const stepActiveIndex = (current: number, count: number, direction: 'down' | 'up'): number => {
  if (count === 0) {
    return -1;
  }
  if (direction === 'down') {
    return current < 0 ? 0 : Math.min(current + 1, count - 1);
  }
  return current < 0 ? count - 1 : Math.max(current - 1, 0);
};

/** The trimmed tag name to add, or null when it is empty, not allowed, or already applied. */
export const acceptableTagName = (tagName: string, canAdd: boolean, appliedTagNames: Set<string>): string | null => {
  const trimmed = tagName.trim();
  if (!trimmed || !canAdd || appliedTagNames.has(trimmed.toLowerCase())) {
    return null;
  }
  return trimmed;
};

/** ARIA / data attributes for a listbox row: the create row is a button, suggestions are options. */
export const listboxRowAria = (
  kind: 'create' | 'suggestion',
  label: string,
  isActive: boolean,
  listboxId: string,
  index: number,
) => {
  const isCreate = kind === 'create';
  return {
    id: `${listboxId}-opt-${index}`,
    role: isCreate ? 'button' : 'option',
    'aria-label': isCreate ? label : undefined,
    'aria-selected': isCreate ? undefined : isActive,
    'data-active': isActive || undefined,
  } as const;
};
