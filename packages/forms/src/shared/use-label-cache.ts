import { useCallback, useRef } from 'react';

/**
 * Remembers every option label seen so far, so a value whose option has since
 * left the list (async search, filtering) still renders its text.
 */
export const useLabelCache = (options: readonly { value: string; label: string }[]) => {
  const labelCacheRef = useRef<Map<string, string>>(new Map());
  for (const o of options) {
    // oxlint-disable-next-line react/refs -- the cache must absorb the current options in this same render so chips for values that left `options` keep their label
    labelCacheRef.current.set(o.value, o.label);
  }
  return useCallback((v: string) => labelCacheRef.current.get(v) ?? v, []);
};
