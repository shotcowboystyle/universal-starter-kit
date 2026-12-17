import type { SearchInputHandle } from './geo-types';

/**
 * A search input that is already focused (restored by the OS) opens the results
 * right away; otherwise a deliberate press focuses it first, so the keyboard
 * opens before the modal mounts.
 */
export const focusOrOpenResults = (input: SearchInputHandle | null, focusInput: boolean, openResults: () => void) => {
  if (input?.isFocused?.()) {
    openResults();
  } else if (focusInput) {
    input?.focus();
  }
};
