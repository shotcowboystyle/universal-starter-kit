import { useEffect, useState } from 'react';

const readStop = (style: CSSStyleDeclaration, index: number): string => {
  const stop = style.getPropertyValue(`--color${index}`).trim();
  return stop === '' ? style.getPropertyValue(`--color-${index}`).trim() : stop;
};

const readScale = (): string[] | null => {
  if (typeof document === 'undefined') {
    return null;
  }
  const style = getComputedStyle(document.documentElement);
  const stops = Array.from({ length: 12 }, (_, index) => readStop(style, index + 1));
  return stops.includes('') ? null : stops;
};

/**
 * Returns the current theme's 12 color values read from CSS custom
 * properties (--color1 … --color12). Returns null on the server or
 * when the variables aren't available.
 */
export const useColorScale = (): string[] | null => {
  const [scale, setScale] = useState<string[] | null>(() => readScale());

  // oxlint-disable-next-line react-doctor/rendering-hydration-no-flicker -- re-read after hydration: the server snapshot is null, the client initial state reads the DOM
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- same re-read; sync with CSS variables that only exist after mount
    setScale(readScale());
  }, []);

  return scale;
};
