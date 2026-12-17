import { queryPermissionState } from '../../shared/capability-preflight';
import type { CapabilityPreflightResult } from '../../shared/capability-preflight';
import { t } from '../../shared/t';

/**
 * Geolocation capability pre-flight. Runs BEFORE
 * the locate surface / permission prompt is presented: checks secure context,
 * geolocation API support, and that permission is not hard-denied. A `prompt`
 * permission state passes — the prompt happens inside the stable locate
 * surface, never as a locating-flash-then-fail flicker.
 */
export const preflightGeolocation = async (): Promise<CapabilityPreflightResult> => {
  if (typeof navigator === 'undefined' || navigator.geolocation == null) {
    const insecure = typeof window !== 'undefined' && !window.isSecureContext;
    return {
      ok: false,
      reason: insecure
        ? t('Geolocation unavailable: insecure context (HTTPS required).')
        : t('Geolocation unavailable: not supported in this browser.'),
    };
  }
  const permission = await queryPermissionState('geolocation');
  if (permission === 'denied') {
    return {
      ok: false,
      reason: t('Geolocation unavailable: permission denied. Allow location access in browser settings.'),
    };
  }
  return { ok: true };
};

/** Runs the preflight and always clears the in-flight flag, even if the preflight throws. */
export const preflightOnce = async (inFlight: { current: boolean }): Promise<CapabilityPreflightResult> => {
  try {
    return await preflightGeolocation();
  } finally {
    inFlight.current = false;
  }
};

const GEO_ERROR_MESSAGES = new Map<number, () => string>([
  [1, () => t('Location permission denied. Please allow location access.')],
  [2, () => t('Location unavailable. Try again or enter coordinates manually.')],
  [3, () => t('Location request timed out. Try again.')],
]);

export const mapGeolocationError = (err: GeolocationPositionError | { message?: string; code?: number }): string => {
  const code = 'code' in err ? err.code : undefined;
  const known = code === undefined ? undefined : GEO_ERROR_MESSAGES.get(code);
  if (known !== undefined) {
    return known();
  }
  const { message } = err;
  return message !== undefined && message !== '' ? message : t('Failed to get location');
};
