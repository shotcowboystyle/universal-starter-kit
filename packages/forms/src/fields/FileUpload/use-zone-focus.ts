import { ensureKeyboardModalityTracking, wasKeyboardFocus } from '@repo/theme';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isWeb } from 'tamagui';
import type { TamaguiElement } from 'tamagui';

// Native owns no listeners, so its effect cleanup has nothing to release.
const noopCleanup = () => {
  // intentionally empty
};

/** Keyboard-origin focus ring state for the dropzone, plus the native-node focus/blur binding. */
export const useZoneFocus = () => {
  const [kbZoneFocus, setKbZoneFocus] = useState(false);
  const zoneCleanupRef = useRef<(() => void) | null>(null);
  const lastZoneInputWasKeyboardRef = useRef(false);

  const releaseZoneListeners = useCallback(() => {
    zoneCleanupRef.current?.();
    zoneCleanupRef.current = null;
  }, []);

  // Remember whether the last input was a key or a pointer.
  useEffect(() => {
    if (!isWeb) {
      return noopCleanup;
    }
    ensureKeyboardModalityTracking();
    const onKey = () => {
      lastZoneInputWasKeyboardRef.current = true;
    };
    const onPointer = () => {
      lastZoneInputWasKeyboardRef.current = false;
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
    };
  }, []);

  const paintZoneRing = useCallback(() => {
    if (lastZoneInputWasKeyboardRef.current || wasKeyboardFocus()) {
      setKbZoneFocus(true);
    }
  }, []);

  const handleZoneBlur = useCallback(() => {
    setKbZoneFocus(false);
  }, []);

  const bindZoneNode = useCallback(
    (node: TamaguiElement | null) => {
      releaseZoneListeners();
      if (!isWeb || !(node instanceof HTMLElement)) {
        return;
      }
      // oxlint-disable-next-line react-doctor/effect-needs-cleanup -- the matching removeEventListener calls are stored in zoneCleanupRef and run by releaseZoneListeners (rebind and unmount)
      node.addEventListener('focus', paintZoneRing);
      node.addEventListener('blur', handleZoneBlur);
      zoneCleanupRef.current = () => {
        node.removeEventListener('focus', paintZoneRing);
        node.removeEventListener('blur', handleZoneBlur);
      };
    },
    [paintZoneRing, handleZoneBlur, releaseZoneListeners],
  );

  return { kbZoneFocus, bindZoneNode, releaseZoneListeners, handleZoneFocus: paintZoneRing, handleZoneBlur };
};
