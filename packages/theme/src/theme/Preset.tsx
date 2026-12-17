import type { ThemeName } from '@tamagui/web';
import { useContext, useMemo } from 'react';
import type { PropsWithChildren } from 'react';
import { Theme as TamaguiTheme } from 'tamagui';

import { defaultKnobs } from './knobs';
import type { Knobs } from './knobs';
import { PresetContext } from './preset-context';
import type { PresetContextValue } from './preset-context';
import type { Preset as PresetType } from './preset.types';
import { getPreset } from './shared';

export interface PresetProps extends PropsWithChildren {
  /** Named preset to apply. Looked up from the preset registry. */
  preset?: string;
  /** Tamagui theme name (e.g. "blue", "red"). Wraps children in <Theme />. */
  theme?: ThemeName;
  /** Partial knob overrides merged on top of the preset's knobs. */
  overrides?: Partial<Knobs>;
  /** When true (default), inherits from parent Preset. When false, replaces entirely. */
  cascade?: boolean;
}

const hasName = (name: string | undefined): name is string => name !== undefined && name !== '';

/** Inherit the parent's preset (optionally replaced by a named one) and layer the parent's overrides, then ours. */
const cascadedContext = (
  parent: PresetContextValue,
  presetName: string | undefined,
  overrides: Partial<Knobs> | undefined,
): PresetContextValue => {
  const named = hasName(presetName) ? getPreset(presetName) : undefined;
  const base: PresetType = { ...(named ?? parent.preset) };
  const mergedOverrides: Partial<Knobs> = { ...parent.overrides, ...overrides };
  return {
    preset: { ...base, knobs: { ...base.knobs, ...parent.overrides, ...overrides } },
    overrides: Object.keys(mergedOverrides).length > 0 ? mergedOverrides : undefined,
  };
};

/** Start from the named preset, or the defaults when there is no name or it is not registered. */
const freshContext = (presetName: string | undefined, overrides: Partial<Knobs> | undefined): PresetContextValue => {
  const freshDefault: PresetType = {
    // SAFETY: '' is the no-theme sentinel; consumers treat a falsy theme as absent.
    theme: '' as ThemeName,
    knobs: { ...defaultKnobs },
    intents: {},
    tints: [],
  };
  const base = (hasName(presetName) ? getPreset(presetName) : undefined) ?? freshDefault;
  return overrides ? { preset: { ...base, knobs: { ...base.knobs, ...overrides } }, overrides } : { preset: base };
};

export const Preset = ({ children, preset: presetName, theme, overrides, cascade = true }: PresetProps) => {
  const parentCtx = useContext(PresetContext);

  const ctxValue = useMemo(
    () =>
      cascade && parentCtx ? cascadedContext(parentCtx, presetName, overrides) : freshContext(presetName, overrides),
    [cascade, parentCtx, presetName, overrides],
  );

  let element = <PresetContext.Provider value={ctxValue}>{children}</PresetContext.Provider>;

  // Wrap with Tamagui <Theme /> when theme is specified
  if (theme !== undefined && theme !== '') {
    element = <TamaguiTheme name={theme}>{element}</TamaguiTheme>;
  }

  return element;
};
