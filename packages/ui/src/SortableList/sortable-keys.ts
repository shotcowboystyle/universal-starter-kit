/** Pure key / target rules for the sortable rows (no React, unit-testable). */

export type SessionKeyAction = 'cancel' | 'down' | 'up' | 'drop';

const SESSION_KEY_ACTIONS = new Map<string, SessionKeyAction>([
  ['Escape', 'cancel'],
  ['ArrowDown', 'down'],
  ['ArrowUp', 'up'],
  [' ', 'drop'],
  ['Enter', 'drop'],
]);

/** What a key does while a lift session is active; undefined leaves the key alone. */
export const sessionKeyAction = (key: string): SessionKeyAction | undefined => SESSION_KEY_ACTIONS.get(key);

export const isActivationKey = (key: string): boolean => key === ' ' || key === 'Enter';

/** A row/handle key lifts only when sorting is enabled, no session is running, and the key is in `keys`. */
export const shouldLiftOnKey = (enabled: boolean, hasSession: boolean, key: string, keys: readonly string[]): boolean =>
  enabled && !hasSession && keys.includes(key);

/** Id carried by the sortable handle containing `target`, '' when it carries none, null outside any handle. */
export const sortableHandleId = (target: EventTarget | null): string | null => {
  const handle = target instanceof HTMLElement ? target.closest<HTMLElement>('[data-sortable-handle]') : null;
  return handle === null ? null : (handle.dataset.sortableHandle ?? '');
};
