import { useContext } from 'react';
import type { PropsWithChildren } from 'react';
import type { CreateTamaguiProps, TamaguiProviderProps, createTamagui } from 'tamagui';

import { CornerSmoothingStyles } from './corner-smoothing';
import { FontKnobStyles } from './FontKnobStyles';
import { PresetContext } from './preset-context';
import type { PresetContextValue } from './preset-context';

export interface ThemeProviderProps<T extends CreateTamaguiProps = CreateTamaguiProps> extends PropsWithChildren<
  Omit<TamaguiProviderProps, 'config' | 'defaultTheme'>
> {
  config?: {
    tamagui: ReturnType<typeof createTamagui<T>>;
  };
  systemTheme?: 'light' | 'dark';
}

/**
 * Mounts the font and corner-shape stylesheets and provides `value` as the
 * preset context — unless an ancestor already provides one (a Storybook
 * decorator), in which case it only mounts the stylesheets.
 */
export const KnobContextBoundary = ({ value, children }: PropsWithChildren<{ value: PresetContextValue }>) => {
  const existingCtx = useContext(PresetContext);

  const tree = (
    <>
      <FontKnobStyles />
      <CornerSmoothingStyles />
      {children}
    </>
  );

  if (existingCtx) {
    return tree;
  }

  return <PresetContext.Provider value={value}>{tree}</PresetContext.Provider>;
};
