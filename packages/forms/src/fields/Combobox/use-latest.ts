import { useLayoutEffect, useRef } from 'react';

/**
 * A ref that always holds the value from the latest committed render, for
 * listeners and animation-frame callbacks that must read current state without
 * being re-subscribed on every change.
 */
export const useLatest = <T>(value: T) => {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
};
