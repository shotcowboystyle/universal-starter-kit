import { wasKeyboardFocus } from '@repo/theme';
import { useCallback, useState } from 'react';

/**
 * Roving focus index (-1 = none) for a keyboard-navigable collection. Focusing
 * the container by keyboard lands on the first item; pointer focus leaves the
 * index alone so clicking the container never paints a focus ring.
 */
export const useKeyboardFocusEntry = () => {
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const handleContainerFocus = useCallback(() => {
    if (!wasKeyboardFocus()) {
      return;
    }
    setFocusedIndex((prev) => Math.max(prev, 0));
  }, []);
  return { focusedIndex, setFocusedIndex, handleContainerFocus };
};
