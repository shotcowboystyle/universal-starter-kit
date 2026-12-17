// Keyboard contract of the date/time input trigger (role=combobox on web).

export type TriggerKeyAction = 'open' | 'reset';

interface TriggerKeyEvent {
  key?: string;
  code?: string;
  preventDefault?: () => void;
}

const OPEN_KEYS = new Set(['Enter', ' ', 'ArrowDown']);
const RESET_KEYS = new Set(['Backspace', 'Delete']);

/** Enter / Space / ArrowDown open the panel; Backspace / Delete clear a non-empty value. */
export const triggerKeyAction = (
  key: string | undefined,
  code: string | undefined,
  hasValue: boolean,
): TriggerKeyAction | null => {
  if (code === 'Space' || (key !== undefined && OPEN_KEYS.has(key))) {
    return 'open';
  }
  return hasValue && key !== undefined && RESET_KEYS.has(key) ? 'reset' : null;
};

/** Run the handler for a key press, swallowing the browser default when the key was ours. */
export const dispatchTriggerKey = (
  e: TriggerKeyEvent,
  hasValue: boolean,
  handlers: Record<TriggerKeyAction, () => void>,
): void => {
  const action = triggerKeyAction(e.key, e.code, hasValue);
  if (action === null) {
    return;
  }
  e.preventDefault?.();
  handlers[action]();
};
