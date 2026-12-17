import { useCallback, useState } from 'react';

import { defaultKnobs } from './knobs';
import type { Knobs } from './knobs';
import { getPreset } from './shared';
import { mergeKnobChanges } from './use-theme-shared';

export type { ThemeScheme } from './use-theme-shared';

// ---------------------------------------------------------------------------
// useTheme hook — knob-aware (native variant uses local state only, no cookies)
// ---------------------------------------------------------------------------

export const useTheme = (): [
  Knobs,
  (knobs?: Partial<Knobs>) => void,
  boolean,
  (presetName: string) => void,
  string | undefined,
] => {
  const [localKnobs, setLocalKnobs] = useState<Knobs>(() => ({ ...defaultKnobs }));
  const [activePreset, setActivePreset] = useState<string | undefined>();

  const setKnobs = useCallback((partial?: Partial<Knobs>): void => {
    if (!partial) {
      return;
    }
    setLocalKnobs((prev) => {
      const { updated, hasChanges } = mergeKnobChanges(prev, partial);
      return hasChanges ? updated : prev;
    });
  }, []);

  const setPresetFn = useCallback((newPresetName: string) => {
    const preset = getPreset(newPresetName);
    const knobs = preset?.knobs ?? defaultKnobs;
    setActivePreset(newPresetName);
    setLocalKnobs(knobs);
  }, []);

  return [localKnobs, setKnobs, false, setPresetFn, activePreset];
};
