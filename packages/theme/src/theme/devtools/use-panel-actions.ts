/**
 * The ThemeDevtoolsPanel's bulk actions: apply a design profile, clear, reset
 * or default the knobs, copy a snapshot and randomize. Each one resets the
 * panel's override/pin/expand bookkeeping alongside the knob change.
 */

import { writeToClipboard } from '@repo/platform';
import { useCallback, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';

import { defaultKnobs } from '../knobs';
import type { InteractionState, Knobs } from '../knobs';

import { designProfiles } from './design-profiles';
import {
  applyProfileColor,
  buildPanelSnapshot,
  knobKeys,
  present,
  profileKnobPartial,
  randomizeAppearance,
  randomKnobPartial,
  resolveInheritedKnob,
  withStateEntry,
} from './panel-logic';
import type { DesignProfile, TamaguiConfigLike } from './panel-logic';
import type { SchemeHook } from './use-panel-state';

export type CopyStatus = 'idle' | 'copied' | 'error';

type KeySetter = Dispatch<SetStateAction<Set<string>>>;

const copyOutcome = (copied: boolean): CopyStatus => (copied ? 'copied' : 'error');

const COPY_STATUS_RESET_MS = 2000;

interface PanelActionsInput {
  knobs: Knobs;
  setKnobs: (partial?: Partial<Knobs>) => void;
  setPreset: (presetName: string) => void;
  activePresetName: string | undefined;
  activeProfile: string;
  setActiveProfile: (profileName: string) => void;
  setOverrides: KeySetter;
  pinnedKnobs: ReadonlySet<string>;
  setPinnedKnobs: KeySetter;
  expandedKnobs: ReadonlySet<string>;
  setExpandedKnobs: KeySetter;
  animationOptions: readonly string[];
  scheme: SchemeHook | undefined;
  themeColors: string[] | undefined;
  currentThemeColor: string | undefined;
  onThemeColorChange: ((color: string) => void) | undefined;
  tamaguiConfig: TamaguiConfigLike | undefined;
}

export const usePanelActions = (input: PanelActionsInput) => {
  const {
    knobs,
    setKnobs,
    setPreset,
    activePresetName,
    activeProfile,
    setActiveProfile,
    setOverrides,
    pinnedKnobs,
    setPinnedKnobs,
    expandedKnobs,
    setExpandedKnobs,
    animationOptions,
    scheme,
    themeColors,
    currentThemeColor,
    onThemeColorChange,
    tamaguiConfig,
  } = input;

  const applyProfile = useCallback(
    (profileName: string, profile: DesignProfile) => {
      setKnobs(profileKnobPartial(profile));
      setOverrides(new Set<string>(knobKeys));
      setPinnedKnobs(new Set());
      setActiveProfile(profileName);
      applyProfileColor(profile, onThemeColorChange);
    },
    [setKnobs, setOverrides, setPinnedKnobs, setActiveProfile, onThemeColorChange],
  );

  const handleProfileChange = useCallback(
    (profileName: string) => {
      const profile = designProfiles.get(profileName);
      if (profile) {
        applyProfile(profileName, profile);
      } else if (profileName === '') {
        setActiveProfile('');
      }
    },
    [applyProfile, setActiveProfile],
  );

  /** Back to the active preset's knobs, or the defaults for the anonymous preset. */
  const restorePresetKnobs = useCallback(() => {
    if (present(activePresetName)) {
      setPreset(activePresetName);
    } else {
      // Anonymous default preset (no `mp.preset` cookie): resetting must
      // still clear the persisted overrides instead of silently no-opping.
      setKnobs({ ...defaultKnobs });
    }
  }, [activePresetName, setPreset, setKnobs]);

  const handleClearKnobs = useCallback(() => {
    setExpandedKnobs(new Set());
    const profile = designProfiles.get(activeProfile);
    if (profile) {
      applyProfile(activeProfile, profile);
      return;
    }
    setOverrides(new Set());
    setPinnedKnobs(new Set());
    setActiveProfile('');
    restorePresetKnobs();
  }, [
    activeProfile,
    applyProfile,
    restorePresetKnobs,
    setExpandedKnobs,
    setOverrides,
    setPinnedKnobs,
    setActiveProfile,
  ]);

  const handleApplyDefaults = useCallback(() => {
    setOverrides(new Set<string>(knobKeys));
    setPinnedKnobs(new Set());
    setExpandedKnobs(new Set());
    setActiveProfile('');
    setPreset('');
    setKnobs({ ...defaultKnobs });
  }, [setPreset, setKnobs, setOverrides, setPinnedKnobs, setExpandedKnobs, setActiveProfile]);

  const handleResetToPreset = useCallback(() => {
    restorePresetKnobs();
    setOverrides(new Set());
  }, [restorePresetKnobs, setOverrides]);

  const handlePresetChange = useCallback(
    (presetName: string) => {
      if (!presetName) {
        return;
      }
      setPreset(presetName);
      setOverrides(new Set());
    },
    [setPreset, setOverrides],
  );

  const handleRandomize = useCallback(() => {
    const partial = randomKnobPartial(pinnedKnobs, animationOptions, expandedKnobs);
    setOverrides(new Set<string>(knobKeys));
    setKnobs(partial);
    randomizeAppearance(pinnedKnobs, themeColors, onThemeColorChange, scheme);
    setActiveProfile('');
  }, [
    setKnobs,
    setOverrides,
    setActiveProfile,
    themeColors,
    onThemeColorChange,
    scheme,
    pinnedKnobs,
    expandedKnobs,
    animationOptions,
  ]);

  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');

  const handleCopySnapshot = useCallback(async () => {
    const snapshot = buildPanelSnapshot({ knobs, activePresetName, scheme, currentThemeColor, tamaguiConfig });
    setCopyStatus(copyOutcome(await writeToClipboard(snapshot)));
    setTimeout(() => {
      setCopyStatus('idle');
    }, COPY_STATUS_RESET_MS);
  }, [knobs, activePresetName, scheme, currentThemeColor, tamaguiConfig]);

  return {
    copyStatus,
    handleProfileChange,
    handleClearKnobs,
    handleApplyDefaults,
    handleResetToPreset,
    handlePresetChange,
    handleRandomize,
    handleCopySnapshot,
  };
};

interface KnobEditingInput {
  knobs: Knobs;
  setKnobs: (partial?: Partial<Knobs>) => void;
  knobsRef: RefObject<Knobs>;
  overrides: ReadonlySet<string>;
  setOverrides: KeySetter;
  activePresetName: string | undefined;
  activeProfile: string;
  setActiveProfile: (profileName: string) => void;
}

/** Reads and writes of individual knobs (and their per-state entries), tracking which ones the user set. */
export const useKnobEditing = (input: KnobEditingInput) => {
  const { knobs, setKnobs, knobsRef, overrides, setOverrides, activePresetName, activeProfile, setActiveProfile } =
    input;

  const set = useCallback(
    <K extends keyof Knobs>(key: K, value: Knobs[K]) => {
      setOverrides((prev) => new Set(prev).add(key));
      const partial: Partial<Knobs> = {};
      Object.assign(partial, { [key]: value });
      setKnobs(partial);
      setActiveProfile('');
    },
    [setKnobs, setOverrides, setActiveProfile],
  );

  const inheritedKnob = useCallback(
    <K extends keyof Knobs>(key: K): Knobs[K] =>
      resolveInheritedKnob(key, activePresetName, designProfiles.get(activeProfile)),
    [activeProfile, activePresetName],
  );

  const unset = useCallback(
    (key: keyof Knobs) => {
      setOverrides((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      const partial: Partial<Knobs> = {};
      Object.assign(partial, { [key]: inheritedKnob(key) });
      setKnobs(partial);
    },
    [setKnobs, setOverrides, inheritedKnob],
  );

  const setStateKnob = useCallback(
    (state: InteractionState, key: string, value: string) => {
      setKnobs(withStateEntry(knobsRef.current, state, key, value));
      setOverrides((prev) => new Set(prev).add(state));
      setActiveProfile('');
    },
    [setKnobs, setOverrides, setActiveProfile, knobsRef],
  );

  /** The value only if the user has explicitly overridden it, else undefined. */
  const getOverride = <K extends keyof Knobs>(key: K): Knobs[K] | undefined =>
    overrides.has(key) ? knobs[key] : undefined;

  const getStateKnob = (state: InteractionState, key: string): string => {
    const entry = Object.entries<string | undefined>({ ...knobs[state] }).find(([name]) => name === key);
    return entry?.[1] ?? '';
  };

  return { set, unset, setStateKnob, getOverride, getStateKnob };
};
