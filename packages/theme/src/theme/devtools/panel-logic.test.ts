import type { ThemeName } from '@tamagui/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defaultKnobs } from '../knobs';
import type { Knobs } from '../knobs';
import { clearPresets, registerPreset } from '../shared';

import {
  applyProfileColor,
  areAllStateKnobsExpanded,
  clearedStateKnobs,
  initialOverrideKeys,
  stateKnobKeys,
  toggleAllStateKnobs,
  toggleKey,
  togglePinnedKey,
  withStateEntry,
  buildPanelSnapshot,
  extractThemeTokenColors,
  knobKeys,
  profileKnobPartial,
  randomizeAppearance,
  randomKnobPartial,
  randomStateKnobs,
  resolveInheritedKnob,
  snapshotKnobValues,
} from './panel-logic';

const ramp = (prefix: string, values: Record<number, string | { val: string | number }>) =>
  Object.fromEntries(Object.entries(values).map(([step, value]) => [`${prefix}${step}`, value]));

describe(extractThemeTokenColors, () => {
  const config = {
    themes: {
      light: ramp('color', { 1: '#111111', 2: { val: '#222222' } }),
      light_blue: ramp('color', { 1: '#0000aa' }),
      dark: ramp('accent', { 1: '#aaaaaa' }),
      dark_empty: {},
    },
  };

  it('reads 12 tokens, unwrapping token objects and blanking missing steps', () => {
    const colors = extractThemeTokenColors(config, 'light');
    expect(colors).toHaveLength(12);
    expect(colors?.slice(0, 3)).toStrictEqual(['#111111', '#222222', '']);
  });

  it('prefers the tinted sub-theme and falls back to the base scheme', () => {
    expect(extractThemeTokenColors(config, 'light', 'blue')?.[0]).toBe('#0000aa');
    expect(extractThemeTokenColors(config, 'light', 'missing')?.[0]).toBe('#111111');
    expect(extractThemeTokenColors(config, 'dark', 'empty', 'accent')?.[0]).toBe('#aaaaaa');
  });

  it('is undefined without themes or when no token is set', () => {
    expect(extractThemeTokenColors(undefined, 'light')).toBeUndefined();
    expect(extractThemeTokenColors({}, 'light')).toBeUndefined();
    expect(extractThemeTokenColors(config, 'dark')).toBeUndefined();
  });
});

describe(snapshotKnobValues, () => {
  it('flattens per-state groups to dotted keys', () => {
    const values = snapshotKnobValues({ ...defaultKnobs, hover: { elevation: 'large' } });
    expect(values.fillStyle).toBe(defaultKnobs.fillStyle);
    expect(values['hover.elevation']).toBe('large');
  });
});

describe(buildPanelSnapshot, () => {
  it('reports the scheme and the light/dark ramps of the active color', () => {
    const themes = { light_blue: ramp('color', { 1: '#0000aa' }), dark_blue: ramp('color', { 1: '#0000ff' }) };
    const snapshot = buildPanelSnapshot({
      knobs: defaultKnobs,
      activePresetName: 'bold',
      scheme: { setting: 'system', value: 'dark' },
      currentThemeColor: 'blue',
      tamaguiConfig: { themes },
    });
    expect(snapshot).toContain('**Preset**: bold');
    expect(snapshot).toContain('**Resolved scheme**: dark');
    expect(snapshot).toContain('| $color1 | #0000aa |');
    expect(snapshot).toContain('| $color1 | #0000ff |');
  });

  it('degrades to empty ramps without a config', () => {
    const snapshot = buildPanelSnapshot({ knobs: defaultKnobs });
    expect(snapshot).toContain('_(no theme colors available)_');
  });
});

describe(profileKnobPartial, () => {
  it('carries knob values and splits hover/press rows into their state groups', () => {
    const partial = profileKnobPartial({
      fillStyle: 'filled',
      color: 'blue',
      'hover.elevation': 'medium',
      'press.elevation': 'small',
      'hover.size': '',
      unrelated: 'ignored',
    });
    expect(partial).toStrictEqual({
      fillStyle: 'filled',
      hover: { elevation: 'medium' },
      press: { elevation: 'small' },
    });
  });

  it('omits state groups when the profile has no rows for them', () => {
    expect(profileKnobPartial({ size: 'medium' })).toStrictEqual({ size: 'medium' });
  });
});

describe(applyProfileColor, () => {
  it('hands the profile color to the host, only when both exist', () => {
    const onColor = vi.fn<(color: string) => void>();
    applyProfileColor({ color: 'purple' }, onColor);
    expect(onColor).toHaveBeenCalledWith('purple');
    onColor.mockClear();
    applyProfileColor({ fillStyle: 'filled' }, onColor);
    applyProfileColor({ color: '' }, onColor);
    applyProfileColor({ color: 'purple' });
    expect(onColor).not.toHaveBeenCalled();
  });
});

describe(resolveInheritedKnob, () => {
  afterEach(clearPresets);

  it('prefers the profile, then the preset, then the default', () => {
    registerPreset('inherit-test', {
      theme: 'gray' as ThemeName,
      knobs: { ...defaultKnobs, size: 'large' },
      intents: {},
      tints: [],
    });
    expect(resolveInheritedKnob('size', 'inherit-test', { size: 'small' })).toBe('small');
    expect(resolveInheritedKnob('size', 'inherit-test')).toBe('large');
    expect(resolveInheritedKnob('size', 'missing', { size: '' })).toBe(defaultKnobs.size);
    expect(resolveInheritedKnob('size')).toBe(defaultKnobs.size);
  });
});

describe('randomization', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('randomizes every unpinned knob and leaves pinned ones alone', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const partial = randomKnobPartial(new Set(['fillStyle']), ['none', 'quick'], new Set());
    expect(partial).not.toHaveProperty('fillStyle');
    expect(partial.animation).toBe('none');
    expect(partial.size).toBeDefined();
    expect(knobKeys).toContain('animation');
  });

  it('adds random state rows for expanded knobs, never for size', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const states = randomStateKnobs(new Set(['fillStyle', 'size', 'animation']));
    expect(states.hover).toStrictEqual({ fillStyle: expect.any(String) });
    expect(Object.keys(states)).toStrictEqual(['hover', 'press', 'focus', 'focusVisible']);
    expect(randomStateKnobs(new Set(['size']))).toStrictEqual({});
    expect(randomKnobPartial(new Set(), [], new Set(['space']))).toHaveProperty('hover');
  });

  it('randomizes theme color and scheme unless pinned', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const onColor = vi.fn<(color: string) => void>();
    const scheme = { set: vi.fn<(setting: 'light' | 'dark') => void>() };
    randomizeAppearance(new Set(), ['', 'red', 'blue'], onColor, scheme);
    expect(onColor).toHaveBeenCalledWith('blue');
    expect(scheme.set).toHaveBeenCalledWith('dark');
  });

  it('skips pinned and unavailable appearance controls', () => {
    const onColor = vi.fn<(color: string) => void>();
    const scheme = { set: vi.fn<(setting: 'light' | 'dark') => void>() };
    randomizeAppearance(new Set(['color', 'scheme']), ['red', 'blue'], onColor, scheme);
    randomizeAppearance(new Set(), [''], onColor);
    randomizeAppearance(new Set(), [], onColor);
    expect(onColor).not.toHaveBeenCalled();
    expect(scheme.set).not.toHaveBeenCalled();
  });
});

describe('override and disclosure bookkeeping', () => {
  it('seeds overrides with the knobs that differ from the preset or defaults', () => {
    expect([...initialOverrideKeys(defaultKnobs)]).toStrictEqual([]);
    const changed = { ...defaultKnobs, fillStyle: 'outlined' as const };
    expect([...initialOverrideKeys(changed)]).toStrictEqual(['fillStyle']);
  });

  it('toggles a key in and out of a set without mutating it', () => {
    const original = new Set(['a']);
    expect([...toggleKey(original, 'b')]).toStrictEqual(['a', 'b']);
    expect([...toggleKey(original, 'a')]).toStrictEqual([]);
    expect([...original]).toStrictEqual(['a']);
  });

  it('pins and unpins a knob together with its per-state rows', () => {
    const pinned = togglePinnedKey(new Set(), 'space');
    expect([...pinned].toSorted()).toStrictEqual([
      'focus.space',
      'focusVisible.space',
      'hover.space',
      'press.space',
      'space',
    ]);
    expect(togglePinnedKey(pinned, 'space').size).toBe(0);
  });

  it('expands every state-capable knob, or collapses them when all are open', () => {
    const all = toggleAllStateKnobs(new Set());
    expect(all.size).toBe(stateKnobKeys.length);
    expect(areAllStateKnobsExpanded(all)).toBe(true);
    expect(toggleAllStateKnobs(all).size).toBe(0);
    expect(areAllStateKnobsExpanded(new Set(['fillStyle']))).toBe(false);
  });

  it('clears named keys only in the states that hold them', () => {
    const current: Knobs = {
      ...defaultKnobs,
      hover: { elevation: 'large', space: 'small' },
      press: { borderWidth: 'medium' },
    };
    const cleared = clearedStateKnobs(current, ['elevation']);
    expect(Object.keys(cleared)).toStrictEqual(['hover']);
    expect(cleared.hover).toHaveProperty('space', 'small');
    expect(cleared.hover?.elevation).toBeUndefined();
    expect(Object.keys(clearedStateKnobs(current, ['missing']))).toStrictEqual([]);
  });

  it('sets one state entry, clearing it when the value is empty', () => {
    const current: Knobs = { ...defaultKnobs, hover: { elevation: 'large' } };
    expect(withStateEntry(current, 'hover', 'space', 'small')).toStrictEqual({
      hover: { elevation: 'large', space: 'small' },
    });
    expect(withStateEntry(current, 'hover', 'elevation', '').hover?.elevation).toBeUndefined();
  });
});
