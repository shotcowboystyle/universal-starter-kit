/**
 * Hooks behind ThemeDevtoolsPanel: persisted pin/expand disclosure state, the
 * devtools-chrome <-> website scheme sync, and the preset picker's options.
 */

import { storage } from '@repo/store';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { isObject, isString } from '../../type-guards';
import type { Knobs } from '../knobs';
import { getPresetNames } from '../shared';

import {
  areAllStateKnobsExpanded,
  clearedStateKnobs,
  present,
  stateKnobKeys,
  stateKnobKeySet,
  toggleAllStateKnobs,
  toggleKey,
  togglePinnedKey,
} from './panel-logic';

type SchemeSetting = 'system' | 'light' | 'dark';

export interface SchemeHook {
  setting: SchemeSetting;
  value: 'light' | 'dark';
  set: (s: SchemeSetting) => void;
}

/** Storage key used by TanStack Devtools for its own settings. */
const tanstackDevtoolsSettings = 'tanstack_devtools_settings';

/** Storage key for persisted pinned knobs. */
const pinnedKnobsStorageKey = 'ts-theme-pinned';

/** Storage key for persisted expanded knob groups (those showing state sub-rows). */
const expandedKnobsStorageKey = 'ts-theme-expanded';

const readStoredSet = (storageKey: string): Set<string> => {
  try {
    const raw = storage.getItem(storageKey);
    const stored = isString(raw) ? raw : null;
    if (present(stored)) {
      const parsed: unknown = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        return new Set(parsed.filter(isString));
      }
    }
  } catch {
    // Safe to continue: unreadable or corrupt persisted panel state falls back to an empty set.
  }
  return new Set();
};

const persistSet = async (storageKey: string, value: ReadonlySet<string>): Promise<void> => {
  try {
    await storage.setItem(storageKey, JSON.stringify([...value]));
  } catch {
    // Safe to continue: persisting panel state is best-effort (storage may be unavailable).
  }
};

/** The persisted TanStack devtools settings, or an empty object when nothing usable is stored. */
const parseDevtoolsSettings = (raw: string | null | undefined): object => {
  const parsed: unknown = present(raw) ? JSON.parse(raw) : {};
  return isObject(parsed) ? parsed : {};
};

const syncDevtoolsSettingsTheme = async (schemeValue: string): Promise<void> => {
  try {
    const settings = parseDevtoolsSettings(await storage.getItem(tanstackDevtoolsSettings));
    if (!('theme' in settings) || settings.theme !== schemeValue) {
      await storage.setItem(tanstackDevtoolsSettings, JSON.stringify({ ...settings, theme: schemeValue }));
    }
  } catch {
    // Safe to continue: storage may be unavailable (e.g. SSR, iframe sandbox).
  }
};

/**
 * Pinned knobs and expanded (per-state) knob groups, both persisted. Collapsing
 * a group also clears the state overrides it was showing.
 */
export const useKnobDisclosure = (knobs: Knobs, setKnobs: (partial?: Partial<Knobs>) => void) => {
  const [pinnedKnobs, setPinnedKnobs] = useState<Set<string>>(() => readStoredSet(pinnedKnobsStorageKey));
  const [expandedKnobs, setExpandedKnobs] = useState<Set<string>>(
    () => new Set([...readStoredSet(expandedKnobsStorageKey)].filter((key) => stateKnobKeySet.has(key))),
  );

  const knobsRef = useRef(knobs);
  useEffect(() => {
    knobsRef.current = knobs;
  }, [knobs]);

  useEffect(() => {
    void persistSet(pinnedKnobsStorageKey, pinnedKnobs);
  }, [pinnedKnobs]);

  useEffect(() => {
    void persistSet(expandedKnobsStorageKey, expandedKnobs);
  }, [expandedKnobs]);

  const clearStateOverridesForKeys = useCallback(
    (keys: readonly string[]) => {
      const partial = clearedStateKnobs(knobsRef.current, keys);
      if (Object.keys(partial).length > 0) {
        setKnobs(partial);
      }
    },
    [setKnobs],
  );

  const toggleExpand = useCallback(
    (key: string) => {
      let collapsing = false;
      setExpandedKnobs((prev) => {
        collapsing = prev.has(key);
        return toggleKey(prev, key);
      });
      if (collapsing) {
        clearStateOverridesForKeys([key]);
      }
    },
    [clearStateOverridesForKeys],
  );

  const togglePin = useCallback((key: string) => {
    setPinnedKnobs((prev) => togglePinnedKey(prev, key));
  }, []);

  const allStateKnobsExpanded = useMemo(() => areAllStateKnobsExpanded(expandedKnobs), [expandedKnobs]);

  const handleToggleAllStates = useCallback(() => {
    let collapsingAll = false;
    setExpandedKnobs((prev) => {
      collapsingAll = areAllStateKnobsExpanded(prev);
      return toggleAllStateKnobs(prev);
    });
    if (collapsingAll) {
      clearStateOverridesForKeys(stateKnobKeys);
    }
  }, [clearStateOverridesForKeys]);

  return {
    knobsRef,
    pinnedKnobs,
    setPinnedKnobs,
    expandedKnobs,
    setExpandedKnobs,
    toggleExpand,
    togglePin,
    allStateKnobsExpanded,
    handleToggleAllStates,
  };
};

/**
 * Bidirectional theme sync: devtools panel <-> website color scheme.
 *
 * The scheme (light/dark/system) is orthogonal to knobs and managed entirely
 * by `useUserScheme` (SchemeProvider / @vxrn/color-scheme). A devtools chrome
 * theme change is pushed to the website scheme, and the website scheme is
 * written back to the devtools settings for the next initialization.
 */
export const useDevtoolsSchemeSync = (devtoolsTheme: 'light' | 'dark' | undefined, scheme: SchemeHook | undefined) => {
  const prevDevtoolsTheme = useRef(devtoolsTheme);

  useEffect(() => {
    const previous = prevDevtoolsTheme.current;
    prevDevtoolsTheme.current = devtoolsTheme;
    const changed = previous !== undefined && previous !== devtoolsTheme;
    if (devtoolsTheme && scheme && changed && scheme.value !== devtoolsTheme) {
      scheme.set(devtoolsTheme);
    }
  }, [devtoolsTheme, scheme]);

  const schemeValue = scheme?.value;
  useEffect(() => {
    if (schemeValue) {
      void syncDevtoolsSettingsTheme(schemeValue);
    }
  }, [schemeValue]);
};

/** Registered preset names plus the host's extras, with the empty "custom" entry first. */
export const usePresetOptions = (extraPresets: string[] | undefined): string[] =>
  useMemo(() => {
    const names = new Set<string>([...getPresetNames(), ...(extraPresets ?? [])]);
    return ['', ...[...names].filter(Boolean).toSorted()];
  }, [extraPresets]);
