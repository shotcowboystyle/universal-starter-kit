/**
 * Pure logic behind ThemeDevtoolsPanel: knob randomization, design-profile
 * application, snapshot assembly and theme-token extraction. Nothing here
 * touches React, so each piece is unit-testable on its own.
 */

import { isObject, isString } from '../../type-guards';
import {
  BodyFont,
  BorderRadius,
  BorderWidth,
  defaultKnobs,
  Elevation,
  FillStyle,
  FontWeight,
  HeadingFont,
  interactionStates,
  Size,
  Space,
  TextAccent,
} from '../knobs';
import type { InteractionState, Knobs } from '../knobs';
import { getPreset } from '../shared';

import type { AnimationConfigSource } from './animation-options';
import { buildSnapshot } from './build-snapshot';

export const present = (value: string | null | undefined): value is string => value != null && value !== '';

/** All knob property keys for override tracking. */
export const knobKeys: (keyof Knobs)[] = [
  'fillStyle',
  'borderRadius',
  'cornerSmoothing',
  'borderWidth',
  'elevation',
  'space',
  'size',
  'density',
  'textAccent',
  'headingFont',
  'bodyFont',
  'fontWeight',
  'animation',
  'fieldLabelPlacement',
  'requiredMarking',
  'tableZebra',
  'bulkBarPlacement',
  'selectAllScope',
  'timestampStyle',
  'disabledStyle',
  'formAutofocus',
];

/** A named bundle of knob values (plus an optional theme color) the profile picker applies. */
export interface DesignProfile {
  [key: string]: string | undefined;
  color?: string;
}

// ── Theme tokens ────────────────────────────────────────────────────────────

interface TokenWrapper {
  val: string | number;
}

type ThemeTokenTable = Partial<Record<string, string | TokenWrapper>>;

/** The slice of a Tamagui config (from `createTamagui()`) the panel reads. */
export interface TamaguiConfigLike extends AnimationConfigSource {
  themes?: Partial<Record<string, ThemeTokenTable>>;
}

const tokenText = (token: string | TokenWrapper | undefined): string | undefined => {
  if (isString(token)) {
    return token;
  }
  return isObject(token) && 'val' in token ? String(token.val) : undefined;
};

/** The 12 `prefix1`…`prefix12` tokens of a theme; a missing token is ''. */
const themeTokenColors = (theme: ThemeTokenTable, prefix: 'color' | 'accent'): string[] =>
  Array.from({ length: 12 }, (_, index) => tokenText(theme[`${prefix}${index + 1}`]) ?? '');

/**
 * Extract 12 tokens from a Tamagui config for a given theme name.
 * @param prefix - Token prefix: `"color"` for `$color1`–`$color12`,
 *                 `"accent"` for `$accent1`–`$accent12`.
 * Tries the exact sub-theme name first, then falls back to the base scheme.
 */
export const extractThemeTokenColors = (
  config: TamaguiConfigLike | undefined,
  scheme: 'light' | 'dark',
  colorTheme?: string,
  prefix: 'color' | 'accent' = 'color',
): string[] | undefined => {
  const themes = config?.themes;
  if (!themes) {
    return undefined;
  }
  const names = present(colorTheme) ? [`${scheme}_${colorTheme}`, scheme] : [scheme];
  return names
    .flatMap((name) => {
      const theme = themes[name];
      return theme ? [themeTokenColors(theme, prefix)] : [];
    })
    .find((colors) => colors.some((color) => color !== ''));
};

// ── Snapshot ────────────────────────────────────────────────────────────────

/** Every knob as `key → value` rows; a per-state group contributes `key.state → value` for each set entry. */
export const snapshotKnobValues = (knobs: Knobs): Record<string, string> =>
  Object.fromEntries(
    Object.entries(knobs).flatMap(([key, value]): [string, string][] => {
      if (!isObject(value)) {
        return [[key, String(value)]];
      }
      return Object.entries(value).flatMap(([subKey, subValue]): [string, string][] =>
        isString(subValue) && subValue !== '' ? [[`${key}.${subKey}`, subValue]] : [],
      );
    }),
  );

interface SchemeSnapshot {
  setting: string;
  value: string;
}

/** The markdown snapshot of the panel's current state, as copied to the clipboard. */
export const buildPanelSnapshot = (args: {
  knobs: Knobs;
  activePresetName?: string;
  scheme?: SchemeSnapshot;
  currentThemeColor?: string;
  tamaguiConfig?: TamaguiConfigLike;
}): string =>
  buildSnapshot({
    knobValues: snapshotKnobValues(args.knobs),
    activePreset: args.activePresetName,
    schemeSetting: args.scheme?.setting,
    schemeValue: args.scheme?.value,
    currentColor: args.currentThemeColor,
    lightColors: extractThemeTokenColors(args.tamaguiConfig, 'light', args.currentThemeColor) ?? [],
    darkColors: extractThemeTokenColors(args.tamaguiConfig, 'dark', args.currentThemeColor) ?? [],
  });

// ── Design profiles ─────────────────────────────────────────────────────────

/** The `{ [key]: value }` rows of a profile whose key starts with `prefix`, with the prefix stripped. */
const prefixedEntries = (profile: DesignProfile, prefix: string): Record<string, string> =>
  Object.fromEntries(
    Object.entries(profile).flatMap(([key, value]): [string, string][] =>
      key.startsWith(prefix) && present(value) ? [[key.slice(prefix.length), value]] : [],
    ),
  );

const statePartial = (state: 'hover' | 'press', profile: DesignProfile): Record<string, Record<string, string>> => {
  const values = prefixedEntries(profile, `${state}.`);
  return Object.keys(values).length > 0 ? { [state]: values } : {};
};

/** The knob values a design profile sets, including its `hover.*` / `press.*` rows. */
export const profileKnobPartial = (profile: DesignProfile): Partial<Knobs> => {
  const partial: Partial<Knobs> = {};
  for (const key of knobKeys) {
    const value = profile[key];
    if (present(value)) {
      Object.assign(partial, { [key]: value });
    }
  }
  return Object.assign(partial, statePartial('hover', profile), statePartial('press', profile));
};

/** Hands the profile's theme color to the host, when it has one. */
export const applyProfileColor = (profile: DesignProfile, onThemeColorChange?: (color: string) => void) => {
  if (present(profile.color)) {
    onThemeColorChange?.(profile.color);
  }
};

/** What a knob falls back to once unset: the profile's value, else the preset's, else the default. */
export const resolveInheritedKnob = <K extends keyof Knobs>(
  key: K,
  presetName?: string,
  profile?: DesignProfile,
): Knobs[K] => {
  const profileValue = profile?.[key];
  if (present(profileValue)) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: design profile entries are authored as valid values of their own knob
    return profileValue as Knobs[K];
  }
  const presetValue = present(presetName) ? getPreset(presetName)?.knobs?.[key] : undefined;
  return presetValue ?? defaultKnobs[key];
};

// ── Randomize ───────────────────────────────────────────────────────────────

// oxlint-disable-next-line sonarjs/pseudo-random -- picks a random UI preset for the randomize button; nothing security-sensitive
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];

/** Options per knob for the randomize button; `animation` is added from the live config. */
const knobEnumOptions = new Map<string, readonly string[]>([
  ['fillStyle', Object.values(FillStyle)],
  ['borderRadius', Object.values(BorderRadius)],
  ['borderWidth', Object.values(BorderWidth)],
  ['elevation', Object.values(Elevation)],
  ['space', Object.values(Space)],
  ['size', Object.values(Size)],
  ['textAccent', Object.values(TextAccent)],
  ['headingFont', Object.values(HeadingFont)],
  ['bodyFont', Object.values(BodyFont)],
  ['fontWeight', Object.values(FontWeight)],
]);

/** A random value for each expanded knob that has options (state rows have no size knob). */
const randomStateRow = (expandedKnobs: ReadonlySet<string>): Record<string, string> =>
  Object.fromEntries(
    [...expandedKnobs].flatMap((key): [string, string][] => {
      const values = key === 'size' ? undefined : knobEnumOptions.get(key);
      return values ? [[key, pick(values)]] : [];
    }),
  );

/** Randomized per-state knob values for every expanded knob (state rows have no size knob). */
export const randomStateKnobs = (expandedKnobs: ReadonlySet<string>): Partial<Knobs> => {
  const partial: Partial<Knobs> = {};
  for (const state of interactionStates) {
    const row = randomStateRow(expandedKnobs);
    if (Object.keys(row).length > 0) {
      Object.assign(partial, { [state]: row });
    }
  }
  return partial;
};

const randomKnob = (key: keyof Knobs, animationOptions: readonly string[]): Record<string, string> => {
  const values = key === 'animation' ? animationOptions : knobEnumOptions.get(key);
  return values ? { [key]: pick(values) } : {};
};

/** A random value for every unpinned knob, plus random state rows for the expanded ones. */
export const randomKnobPartial = (
  pinnedKnobs: ReadonlySet<string>,
  animationOptions: readonly string[],
  expandedKnobs: ReadonlySet<string>,
): Partial<Knobs> => {
  const partial: Partial<Knobs> = {};
  for (const key of knobKeys) {
    if (!pinnedKnobs.has(key)) {
      Object.assign(partial, randomKnob(key, animationOptions));
    }
  }
  if (expandedKnobs.size > 0) {
    Object.assign(partial, randomStateKnobs(expandedKnobs));
  }
  return partial;
};

const randomizeThemeColor = (
  themeColors: readonly string[] | undefined,
  onThemeColorChange: ((color: string) => void) | undefined,
): void => {
  const nonEmpty = themeColors?.filter((color) => color !== '') ?? [];
  if (nonEmpty.length > 0) {
    onThemeColorChange?.(pick(nonEmpty));
  }
};

/** Randomizes the theme color and the color scheme, each unless pinned. */
export const randomizeAppearance = (
  pinnedKnobs: ReadonlySet<string>,
  themeColors: readonly string[] | undefined,
  onThemeColorChange: ((color: string) => void) | undefined,
  scheme?: { set: (setting: 'light' | 'dark') => void },
): void => {
  if (!pinnedKnobs.has('color')) {
    randomizeThemeColor(themeColors, onThemeColorChange);
  }
  if (!pinnedKnobs.has('scheme')) {
    scheme?.set(pick(['light', 'dark'] as const));
  }
};

// ── Disclosure + override bookkeeping ───────────────────────────────────────

/** Knob keys that support per-state overrides. */
export const stateKnobKeys: (keyof Knobs)[] = [
  'fillStyle',
  'borderRadius',
  'borderWidth',
  'elevation',
  'space',
  'textAccent',
  'headingFont',
  'bodyFont',
  'fontWeight',
];

export const stateKnobKeySet = new Set<string>(stateKnobKeys);

/**
 * The knobs the user has set: those differing from what the active preset
 * supplies, which is what the mp.ov.* cookies hold.
 */
export const initialOverrideKeys = (knobs: Knobs, activePresetName?: string): Set<string> => {
  const presetKnobs = present(activePresetName) ? getPreset(activePresetName)?.knobs : undefined;
  return new Set(knobKeys.filter((key) => knobs[key] !== (presetKnobs?.[key] ?? defaultKnobs[key])));
};

/** A copy of `set` with `key` added, or removed when already present. */
export const toggleKey = (set: ReadonlySet<string>, key: string): Set<string> => {
  const next = new Set(set);
  if (!next.delete(key)) {
    next.add(key);
  }
  return next;
};

/** Pinning a knob pins its per-state rows with it; unpinning releases them all. */
export const togglePinnedKey = (pinned: ReadonlySet<string>, key: string): Set<string> => {
  const next = toggleKey(pinned, key);
  const rows = interactionStates.map((state) => `${state}.${key}`);
  for (const row of rows) {
    if (next.has(key)) {
      next.add(row);
    } else {
      next.delete(row);
    }
  }
  return next;
};

export const areAllStateKnobsExpanded = (expanded: ReadonlySet<string>): boolean =>
  stateKnobKeys.every((key) => expanded.has(key));

/** Collapse every state-capable knob when all are open, otherwise open them all. */
export const toggleAllStateKnobs = (expanded: ReadonlySet<string>): Set<string> =>
  areAllStateKnobsExpanded(expanded) ? new Set() : new Set<string>(stateKnobKeys);

/**
 * The per-state knob groups with `keys` explicitly cleared (an explicit
 * `undefined` is what clears a key in the merged state knobs). Only states
 * that currently hold one of the keys appear in the result.
 */
export const clearedStateKnobs = (current: Knobs, keys: readonly string[]): Partial<Knobs> => {
  const keySet = new Set(keys);
  return Object.fromEntries(
    interactionStates.flatMap((state) => {
      const entries = Object.entries<string | undefined>({ ...current[state] });
      const holdsKey = entries.some(([name, value]) => value !== undefined && keySet.has(name));
      const cleared = Object.fromEntries(entries.map(([name, value]) => [name, keySet.has(name) ? undefined : value]));
      return holdsKey ? [[state, cleared]] : [];
    }),
  );
};

/** `current[state]` with one entry set, or cleared when `value` is empty. */
export const withStateEntry = (current: Knobs, state: InteractionState, key: string, value: string): Partial<Knobs> =>
  Object.fromEntries([[state, { ...current[state], [key]: value === '' ? undefined : value }]]);
