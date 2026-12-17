import { useCallback } from 'react';

interface KeyActivationEvent {
  target: unknown;
  currentTarget: unknown;
  key?: string;
  preventDefault?: () => void;
}

/** A key handler that fires `activate` on Enter / Space pressed on the element itself (not a descendant). */
export const useKeyActivation = (activate: () => void) =>
  useCallback(
    (e: KeyActivationEvent) => {
      if (e.target !== e.currentTarget) {
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault?.();
        activate();
      }
    },
    [activate],
  );
