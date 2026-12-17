/**
 * Cell to move focus to for a navigation key pressed in cell `index` of
 * `length`, or `null` when the key does not navigate from there.
 */
export const otpNavTarget = (key: string, index: number, length: number): number | null => {
  const last = length - 1;
  switch (key) {
    case 'ArrowLeft': {
      return index > 0 ? index - 1 : null;
    }
    case 'ArrowRight': {
      return index < last ? index + 1 : null;
    }
    case 'Home': {
      return index > 0 ? 0 : null;
    }
    case 'End': {
      return index < last ? last : null;
    }
    default: {
      return null;
    }
  }
};

/** Whether `key` deletes the digit in the focused cell. */
export const isOtpDeleteKey = (key: string): boolean => key === 'Backspace' || key === 'Delete';

/**
 * Digits after a delete in cell `index`: a filled cell clears itself; an empty
 * cell clears its predecessor (when there is one).
 */
export const digitsAfterDelete = (digits: readonly string[], index: number): string[] => {
  const next = [...digits];
  if (!digits[index] && index > 0) {
    next[index - 1] = '';
  } else {
    next[index] = '';
  }
  return next;
};
