import { ToastProvider } from '@tamagui/toast';
import { useMemo } from 'react';
import type { PropsWithChildren } from 'react';
import { TamaguiProvider } from 'tamagui';
import type { CreateTamaguiProps } from 'tamagui';

import type { PresetContextValue } from './preset-context';
import { defaultPreset } from './presets';
import { KnobContextBoundary } from './theme-provider-shared';
import type { ThemeProviderProps } from './theme-provider-shared';
import { useTheme } from './use-theme';

export type { ThemeProviderProps } from './theme-provider-shared';

const KnobBridge = ({ children }: PropsWithChildren) => {
  const [knobs] = useTheme();

  const presetCtxValue = useMemo<PresetContextValue>(
    () => ({
      preset: { ...defaultPreset, knobs },
    }),
    [knobs],
  );

  return <KnobContextBoundary value={presetCtxValue}>{children}</KnobContextBoundary>;
};

// ---------------------------------------------------------------------------
// ThemeProvider (simplified — TamaguiProvider + scheme + ToastProvider)
// ---------------------------------------------------------------------------

export const ThemeProvider = <T extends CreateTamaguiProps>({
  children,
  config,
  systemTheme = 'light',
  ...tamaguiProps
}: ThemeProviderProps<T>) => {
  const activeTheme = systemTheme;

  return (
    <TamaguiProvider
      {...tamaguiProps}
      config={config?.tamagui}
      defaultTheme={activeTheme}
      disableInjectCSS={false}>
      <ToastProvider>
        <KnobBridge>{children}</KnobBridge>
      </ToastProvider>
    </TamaguiProvider>
  );
};
