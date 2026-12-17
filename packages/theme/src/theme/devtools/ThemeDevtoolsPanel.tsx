/**
 * TanStack Devtools plugin panel for controlling theme knobs at runtime.
 * Native: this panel is web-only for now. TanStack Devtools does not yet
 * support React Native; when it does, revisit this panel for native compatibility.
 *
 * Controls:
 *  - Color scheme (system / light / dark) via @vxrn/color-scheme
 *  - Preset picker (using registered presets)
 *  - All knobs: fillStyle, borderRadius, cornerSmoothing, borderWidth,
 *    elevation, space, size, density, textAccent, headingFont, bodyFont,
 *    fontWeight, animation,
 *    plus house decisions (fieldLabelPlacement, requiredMarking, tableZebra,
 *    bulkBarPlacement, selectAllScope, timestampStyle, disabledStyle,
 *    formAutofocus)
 *
 * This panel is rendered *inside* the TanStack Devtools shell so it shares
 * the same React tree and can call hooks like `useTheme` / `useUserScheme`.
 *
 * ---------------------------------------------------------------------------
 * Theme sync (devtools panel ↔ website)
 * ---------------------------------------------------------------------------
 * The TanStack Devtools shell has its own "Choose theme" setting (light/dark)
 * stored in shared storage under `tanstack_devtools_settings`. This panel keeps
 * the devtools chrome theme and the website color scheme in sync:
 *
 *  - Devtools → Website: When the user changes the devtools panel theme, the
 *    `devtoolsTheme` prop (passed via the render function callback) updates.
 *    A `useEffect` detects the change and calls `scheme.set()`.
 *
 *  - Website → Devtools: When the user changes the color scheme via this
 *    panel's controls, a `useEffect` writes the resolved scheme value to the
 *    `tanstack_devtools_settings` storage entry. The devtools chrome
 *    picks this up on its next initialization (page reload).
 *
 * ---------------------------------------------------------------------------
 * Cookie / SSR verification
 * ---------------------------------------------------------------------------
 * 1. On every control change, the panel calls `setKnobs(...)` from `useTheme`.
 * 2. `setKnobs` in theme.tsx automatically writes the updated knobs to
 *    `mp.preset` + `mp.ov.*` cookies.
 * 3. On page refresh, SSR reads the cookie from request headers and renders
 *    with the persisted theme — no flash, no hydration mismatch.
 */

import { useMemo, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';

import {
  FillStyle,
  BorderRadius,
  CornerSmoothing,
  BorderWidth,
  Elevation,
  Space,
  Size,
  Density,
  TextAccent,
  HeadingFont,
  BodyFont,
  FontWeight,
  FieldLabelPlacement,
  RequiredMarking,
  TableZebra,
  BulkBarPlacement,
  SelectAllScope,
  TimestampStyle,
  DisabledStyle,
  FormAutofocus,
  interactionStates,
} from '../knobs';
import type { Knobs, InteractionState } from '../knobs';
import { useTheme } from '../use-theme';

import { extractAnimationNames } from './animation-options';
import { ColorLineVisualizer } from './ColorLineVisualizer';
import { designProfiles } from './design-profiles';
import {
  fillIcon as _fillIcon,
  spaceIcon as _spaceIcon,
  sizeIcon as _sizeIcon,
  densityIcon as _densityIcon,
  borderRadiusIcon as _borderRadiusIcon,
  cornerSmoothingIcon as _cornerSmoothingIcon,
  borderWidthIcon as _borderWidthIcon,
  elevationIcon as _elevationIcon,
  textAccentIcon as _textAccentIcon,
  headingFontIcon as _headingFontIcon,
  bodyFontIcon as _bodyFontIcon,
  fontWeightIcon as _fontWeightIcon,
  modeIcon as _modeIcon,
  fieldLabelPlacementIcon as _fieldLabelPlacementIcon,
  requiredMarkingIcon as _requiredMarkingIcon,
  tableZebraIcon as _tableZebraIcon,
  bulkBarPlacementIcon as _bulkBarPlacementIcon,
  selectAllScopeIcon as _selectAllScopeIcon,
  timestampStyleIcon as _timestampStyleIcon,
  disabledStyleIcon as _disabledStyleIcon,
  formAutofocusIcon as _formAutofocusIcon,
} from './knob-icons';
import { extractThemeTokenColors, initialOverrideKeys } from './panel-logic';
import type { TamaguiConfigLike } from './panel-logic';
import { useKnobEditing, usePanelActions } from './use-panel-actions';
import type { CopyStatus } from './use-panel-actions';
import { useDevtoolsSchemeSync, useKnobDisclosure, usePresetOptions } from './use-panel-state';
import type { SchemeHook } from './use-panel-state';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Human-readable labels for interaction states in the state sub-rows. */
const stateDisplayLabels: Record<InteractionState, string> = {
  hover: 'hover',
  press: 'press',
  focus: 'focus',
  focusVisible: 'focusV',
};

const profileNames = ['', ...designProfiles.keys()] as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Pick the dark or light variant of a color by scheme. */
const byScheme = (isDark: boolean, dark: string, light: string): string => (isDark ? dark : light);

/**
 * Inline styles that adapt to the devtools chrome theme (light/dark) so the
 * panel looks correct regardless of the devtools panel theme setting.
 */
const createStyles = (isDark: boolean) => ({
  panel: {
    fontFamily: 'system-ui, -apple-system, sans-serif',
    fontSize: 13,
    color: isDark ? '#e8e8e8' : '#1a1a1a',
    padding: 12,
    display: 'flex' as const,
    flexDirection: 'column' as const,
    gap: 12,
    height: '100%',
    overflowY: 'auto' as const,
    background: 'transparent',
  },
  knobsRow: {
    display: 'flex' as const,
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    alignItems: 'flex-start' as const,
    alignContent: 'flex-start' as const,
    gap: 8,
  },
  card: {
    display: 'flex' as const,
    flexDirection: 'column' as const,
    gap: 4,
    padding: '6px 10px',
    borderRadius: 6,
    border: isDark ? '1px solid #333' : '1px solid #e0e0e0',
    background: isDark ? '#1e1e1e' : '#fafafa',
    minWidth: 140,
  },
  label: {
    fontSize: 11,
    fontWeight: 500,
    color: isDark ? '#888' : '#777',
    whiteSpace: 'nowrap' as const,
    textTransform: 'uppercase' as const,
    letterSpacing: '0.04em',
  },
  select: {
    padding: '3px 6px',
    borderRadius: 4,
    border: isDark ? '1px solid #444' : '1px solid #ccc',
    background: isDark ? '#2a2a2a' : '#fff',
    color: isDark ? '#e8e8e8' : '#1a1a1a',
    cursor: 'pointer',
    fontSize: 13,
    fontFamily: 'inherit',
    outline: 'none',
    width: '100%',
  },
  toggleRow: {
    display: 'flex' as const,
    alignItems: 'center' as const,
    gap: 6,
  },
  toggle: (active: boolean) =>
    ({
      width: 36,
      height: 20,
      borderRadius: 10,
      background: active ? '#7c6cff' : byScheme(isDark, '#444', '#ccc'),
      position: 'relative' as const,
      cursor: 'pointer',
      border: 'none',
      padding: 0,
      transition: 'background 0.2s',
    }) as const,
  toggleKnob: (active: boolean) =>
    ({
      width: 16,
      height: 16,
      borderRadius: 8,
      background: '#fff',
      position: 'absolute' as const,
      top: 2,
      left: active ? 18 : 2,
      transition: 'left 0.2s',
    }) as const,
  iconBtn: (active: boolean) =>
    ({
      width: 30,
      height: 30,
      borderRadius: 6,
      border: active
        ? `1.5px solid ${byScheme(isDark, 'rgba(255,255,255,0.5)', 'rgba(0,0,0,0.35)')}`
        : `1px solid ${byScheme(isDark, 'rgba(255,255,255,0.08)', 'rgba(0,0,0,0.08)')}`,
      background: active ? byScheme(isDark, 'rgba(255,255,255,0.12)', 'rgba(0,0,0,0.06)') : 'transparent',
      cursor: 'pointer',
      display: 'flex' as const,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      padding: 0,
      transition: 'all 0.15s ease',
      outline: 'none',
    }) as const,
  iconRow: {
    display: 'flex' as const,
    gap: 2,
    justifyContent: 'flex-end' as const,
  },
  resetBtn: {
    padding: '4px 10px',
    borderRadius: 4,
    border: isDark ? '1px solid #555' : '1px solid #ccc',
    background: isDark ? '#2a2a2a' : '#f5f5f5',
    color: isDark ? '#e8e8e8' : '#1a1a1a',
    cursor: 'pointer',
    fontSize: 11,
    fontFamily: 'inherit',
    fontWeight: 500,
    transition: 'all 0.15s',
    whiteSpace: 'nowrap' as const,
  },
});

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

const pinCheckboxClass = 'pin-checkbox';
const pinCheckboxSelector = `.${pinCheckboxClass}`;

/** Hover handlers that fade the pin checkbox in over an unpinned card and out again. */
const pinRevealHandlers = (pinned = false) => ({
  onMouseEnter: (e: MouseEvent<HTMLElement>) => {
    const element = e.currentTarget.querySelector(pinCheckboxSelector);
    if (element instanceof HTMLElement && !pinned) {
      element.style.opacity = '0.5';
    }
  },
  onMouseLeave: (e: MouseEvent<HTMLElement>) => {
    const element = e.currentTarget.querySelector(pinCheckboxSelector);
    if (element instanceof HTMLElement && !pinned) {
      element.style.opacity = '0';
    }
  },
});

const PinCheckbox = ({ pinned, onToggle, isDark }: { pinned: boolean; onToggle: () => void; isDark: boolean }) => (
  // oxlint-disable-next-line jsx-a11y/label-has-associated-control, github/a11y-no-title-attribute -- the label wraps its checkbox; the hover title is this dev panel's tooltip
  <label
    title={pinned ? "Pinned — random won't change this" : 'Pin to protect from random'}
    style={{
      position: 'absolute' as const,
      top: 3,
      right: 3,
      display: 'flex',
      alignItems: 'center',
      cursor: 'pointer',
      zIndex: 1,
      opacity: pinned ? 1 : 0,
      transition: 'opacity 0.15s',
    }}
    className={pinCheckboxClass}>
    <input
      type="checkbox"
      checked={pinned}
      onChange={onToggle}
      style={{
        width: 10,
        height: 10,
        margin: 0,
        cursor: 'pointer',
        accentColor: isDark ? '#e8e8e8' : '#1a1a1a',
      }}
    />
  </label>
);

const Dropdown = <V extends string | number | boolean>({
  label,
  options,
  value,
  onChange,
  format,
  styles,
  pinned,
  onTogglePin,
  onUnset,
  isDark,
  children,
}: {
  label: string;
  options: readonly V[];
  value: V;
  onChange: (v: V) => void;
  format?: (v: V) => string;
  styles: ReturnType<typeof createStyles>;
  pinned?: boolean;
  onTogglePin?: () => void;
  onUnset?: () => void;
  isDark?: boolean;
  children?: ReactNode;
}) => {
  const optionStyle = isDark
    ? { backgroundColor: '#1f1f1f', color: '#e8e8e8' }
    : { backgroundColor: '#ffffff', color: '#1a1a1a' };
  return (
    <div
      style={{ ...styles.card, position: 'relative' as const }}
      {...pinRevealHandlers(pinned)}>
      {onTogglePin && (
        <PinCheckbox
          pinned={!!pinned}
          onToggle={onTogglePin}
          isDark={!!isDark}
        />
      )}
      <span style={styles.label}>{label}</span>
      <select
        style={{
          ...styles.select,
          colorScheme: isDark ? 'dark' : 'light',
        }}
        value={value === undefined ? '__unset__' : String(value)}
        onChange={(e) => {
          const rawValue = e.target.value;
          if (rawValue === '__unset__') {
            onUnset?.();
            return;
          }
          const matchedOption = options.find((option) => String(option) === rawValue);
          if (matchedOption !== undefined) {
            onChange(matchedOption);
          }
        }}>
        {onUnset && (
          <option
            value="__unset__"
            style={optionStyle}>
            unset (inherit)
          </option>
        )}
        {options.map((opt) => (
          <option
            key={String(opt)}
            value={String(opt)}
            style={optionStyle}>
            {format ? format(opt) : String(opt)}
          </option>
        ))}
      </select>
      {children}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Icon-based toggle group
// ---------------------------------------------------------------------------

const collapseButtonStyle = (expanded: boolean, isDark: boolean) =>
  ({
    background: 'none',
    border: 'none',
    padding: 0,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    color: isDark ? '#666' : '#aaa',
    transition: 'transform 0.15s, color 0.15s',
    transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)',
    flexShrink: 0,
  }) as const;

const CollapseButton = ({
  expanded,
  onToggle,
  isDark,
}: {
  expanded: boolean;
  onToggle: () => void;
  isDark: boolean;
}) => (
  // oxlint-disable-next-line github/a11y-no-title-attribute -- the hover title is this dev panel's tooltip for icon-only controls
  <button
    type="button"
    title={expanded ? 'Collapse state overrides' : 'Expand state overrides'}
    onClick={onToggle}
    style={collapseButtonStyle(expanded, isDark)}>
    <svg
      width="10"
      height="10"
      viewBox="0 0 10 10"
      fill="none"
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an inline <svg> cannot be an <img>; role="img" with a label names the icon
      role="img"
      aria-label="Toggle">
      <title>Toggle state overrides</title>
      <path
        d="M3 1.5l4 3.5-4 3.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  </button>
);

const IconGroup = <V extends string | number | boolean>({
  label,
  options,
  value,
  onChange,
  icon,
  styles,
  isDark,
  pinned,
  onTogglePin,
  expanded,
  onToggleExpand,
  onUnset,
  children,
}: {
  label: string;
  options: readonly V[];
  /** Pass `undefined` to show nothing selected (no overrides). */
  value: V | undefined;
  onChange: (v: V) => void;
  icon: (v: V, active: boolean, dark: boolean) => ReactNode;
  styles: ReturnType<typeof createStyles>;
  isDark: boolean;
  pinned?: boolean;
  onTogglePin?: () => void;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onUnset?: () => void;
  children?: ReactNode;
}) => (
  <div
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a <fieldset> would add legend and border styling this card layout does not want
    role="group"
    aria-label={label}
    style={{ ...styles.card, position: 'relative' as const }}
    {...pinRevealHandlers(pinned)}>
    {onTogglePin && (
      <PinCheckbox
        pinned={!!pinned}
        onToggle={onTogglePin}
        isDark={isDark}
      />
    )}
    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
      {onToggleExpand && (
        <CollapseButton
          expanded={!!expanded}
          onToggle={onToggleExpand}
          isDark={isDark}
        />
      )}
      <span style={styles.label}>{label}</span>
    </div>
    <div style={styles.iconRow}>
      {onUnset && (
        // oxlint-disable-next-line github/a11y-no-title-attribute -- the hover title is this dev panel's tooltip for icon-only controls
        <button
          type="button"
          style={{
            ...styles.iconBtn(value === undefined),
            padding: '1px 4px',
            fontSize: 10,
            minWidth: 0,
          }}
          onClick={onUnset}
          title="unset (inherit)"
          aria-pressed={value === undefined}>
          ↺
        </button>
      )}
      {options.map((opt) => {
        const active = value !== undefined && opt === value;
        return (
          // oxlint-disable-next-line github/a11y-no-title-attribute -- the hover title is this dev panel's tooltip for icon-only controls
          <button
            key={String(opt)}
            type="button"
            style={styles.iconBtn(active)}
            onClick={() => {
              onChange(opt);
            }}
            title={String(opt)}
            aria-pressed={active}>
            {icon(opt, active, isDark)}
          </button>
        );
      })}
    </div>
    {expanded && children}
  </div>
);

const StateSubRow = ({
  stateName,
  options,
  value,
  onChange,
  icon,
  styles,
  isDark,
}: {
  stateName: string;
  options: readonly string[];
  value: string;
  onChange: (v: string) => void;
  icon: (v: string, active: boolean, dark: boolean) => ReactNode;
  styles: ReturnType<typeof createStyles>;
  isDark: boolean;
}) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
    {/* oxlint-disable-next-line react-doctor/no-tiny-text -- dense dev-panel state label; the state name is repeated in each button's title */}
    <span
      style={{
        fontSize: 9,
        fontWeight: 500,
        color: isDark ? '#666' : '#aaa',
        width: 46,
        textAlign: 'right',
        flexShrink: 0,
      }}>
      {stateName}
    </span>
    <div style={{ ...styles.iconRow, gap: 2 }}>
      {/* oxlint-disable-next-line github/a11y-no-title-attribute -- the hover title is this dev panel's tooltip for icon-only controls */}
      <button
        type="button"
        style={{
          ...styles.iconBtn(value === ''),
          padding: '1px 4px',
          fontSize: 9,
          minWidth: 0,
        }}
        onClick={() => {
          onChange('');
        }}
        title="inherit (no override)">
        –
      </button>
      {options.map((opt) => {
        const active = opt === value;
        return (
          // oxlint-disable-next-line github/a11y-no-title-attribute -- the hover title is this dev panel's tooltip for icon-only controls
          <button
            key={opt}
            type="button"
            style={{ ...styles.iconBtn(active), transform: 'scale(0.85)' }}
            onClick={() => {
              onChange(opt);
            }}
            title={opt}>
            {icon(opt, active, isDark)}
          </button>
        );
      })}
    </div>
  </div>
);

// ---------------------------------------------------------------------------
// Icon renderers — wrappers around shared knobIcons with local color logic
// ---------------------------------------------------------------------------

/** Resolve foreground color for an icon based on active state and theme. */
const ic = (active: boolean, dark: boolean): string =>
  active ? byScheme(dark, '#e8e8e8', '#1a1a1a') : byScheme(dark, '#555', '#bbb');

const modeIcon = (v: SchemeHook['setting'], active: boolean, dark: boolean): ReactNode =>
  _modeIcon(v, ic(active, dark));

const fillIcon = (v: string, active: boolean, dark: boolean): ReactNode => _fillIcon(v, ic(active, dark));

const spaceIcon = (v: string, active: boolean, dark: boolean): ReactNode => _spaceIcon(v, ic(active, dark));

const sizeIcon = (v: string, active: boolean, dark: boolean): ReactNode => _sizeIcon(v, ic(active, dark));

const densityIcon = (v: string, active: boolean, dark: boolean): ReactNode => _densityIcon(v, ic(active, dark));

const borderRadiusIcon = (v: string, active: boolean, dark: boolean): ReactNode =>
  _borderRadiusIcon(v, ic(active, dark));

const cornerSmoothingIcon = (v: string, active: boolean, dark: boolean): ReactNode =>
  _cornerSmoothingIcon(v, ic(active, dark));

const borderWidthIcon = (v: string, active: boolean, dark: boolean): ReactNode => _borderWidthIcon(v, ic(active, dark));

const elevationIconWrap = (v: string, active: boolean, dark: boolean): ReactNode =>
  _elevationIcon(v, ic(active, dark), dark);

const textAccentIcon = (v: string, active: boolean, dark: boolean): ReactNode => _textAccentIcon(v, ic(active, dark));

const headingFontIcon = (v: string, active: boolean, dark: boolean): ReactNode => _headingFontIcon(v, ic(active, dark));

const bodyFontIcon = (v: string, active: boolean, dark: boolean): ReactNode => _bodyFontIcon(v, ic(active, dark));

const fontWeightIcon = (v: string, active: boolean, dark: boolean): ReactNode => _fontWeightIcon(v, ic(active, dark));

const fieldLabelPlacementIcon = (v: string, active: boolean, dark: boolean): ReactNode =>
  _fieldLabelPlacementIcon(v, ic(active, dark));

const requiredMarkingIcon = (v: string, active: boolean, dark: boolean): ReactNode =>
  _requiredMarkingIcon(v, ic(active, dark));

const tableZebraIcon = (v: string, active: boolean, dark: boolean): ReactNode => _tableZebraIcon(v, ic(active, dark));

const bulkBarPlacementIcon = (v: string, active: boolean, dark: boolean): ReactNode =>
  _bulkBarPlacementIcon(v, ic(active, dark));

const selectAllScopeIcon = (v: string, active: boolean, dark: boolean): ReactNode =>
  _selectAllScopeIcon(v, ic(active, dark));

const timestampStyleIcon = (v: string, active: boolean, dark: boolean): ReactNode =>
  _timestampStyleIcon(v, ic(active, dark));

const disabledStyleIcon = (v: string, active: boolean, dark: boolean): ReactNode =>
  _disabledStyleIcon(v, ic(active, dark));

const formAutofocusIcon = (v: string, active: boolean, dark: boolean): ReactNode =>
  _formAutofocusIcon(v, ic(active, dark));

// ---------------------------------------------------------------------------
// Main panel
// ---------------------------------------------------------------------------

export type { TamaguiConfigLike } from './panel-logic';

export interface ThemeDevtoolsPanelProps {
  /**
   * Pass `useUserScheme` from `one` or `@vxrn/color-scheme` so the panel can
   * control light/dark/system without importing `one` directly in the theme package.
   */
  useUserScheme?: () => SchemeHook;

  /**
   * The current TanStack Devtools panel chrome theme (`"light"` or `"dark"`).
   * Passed automatically when the plugin `render` is a function callback.
   * Used for bidirectional theme syncing and adapting panel styles.
   */
  devtoolsTheme?: 'light' | 'dark';

  /**
   * Additional preset names beyond those registered via `registerPreset()`.
   * Merged with auto-discovered presets from the registry.
   */
  extraPresets?: string[];

  /**
   * Available theme color names (e.g. `["blue", "green", "purple", ...]`).
   * When provided, a "Theme" dropdown is shown and colors are included in
   * the randomize action.
   */
  themeColors?: string[];

  /** The currently active theme color name (e.g. `"blue"` or `""`). */
  currentThemeColor?: string;

  /** Callback invoked when the user picks a different theme color. */
  onThemeColorChange?: (color: string) => void;

  /**
   * The Tamagui config object (from `createTamagui()`). When provided, the
   * panel extracts live `$color1`–`$color12` values from the config's themes
   * and passes them to the ColorLineVisualizer. This avoids relying on DOM
   * CSS variable reading which doesn't work inside shadow DOM / isolated
   * rendering contexts like TanStack Devtools.
   */
  tamaguiConfig?: TamaguiConfigLike;
}

const copyButtonLabels = { idle: 'Copy Snapshot', copied: 'Copied!', error: 'Failed' } as const satisfies Record<
  CopyStatus,
  string
>;

const copyButtonStatusStyle = (status: CopyStatus, isDark: boolean) => {
  if (status === 'copied') {
    return { background: byScheme(isDark, '#1a3a1a', '#d4edda'), borderColor: byScheme(isDark, '#2d5a2d', '#a3d9a5') };
  }
  if (status === 'error') {
    return { background: byScheme(isDark, '#3a1a1a', '#f8d7da'), borderColor: byScheme(isDark, '#5a2d2d', '#f5c6cb') };
  }
  return {};
};

type PanelStyles = ReturnType<typeof createStyles>;

const AnimationControl = ({
  options,
  value,
  onChange,
  onUnset,
  styles,
  pinned,
  onTogglePin,
  isDark,
}: {
  options: readonly string[];
  value: Knobs['animation'] | undefined;
  onChange: (animation: Knobs['animation']) => void;
  onUnset: () => void;
  styles: PanelStyles;
  pinned: boolean;
  onTogglePin: () => void;
  isDark: boolean;
}) => (
  <Dropdown
    label="Animation"
    options={options}
    value={value ?? ''}
    onChange={(v) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: the options are the registered animation names, which are valid Animation values
      onChange(v as Knobs['animation']);
    }}
    onUnset={onUnset}
    styles={styles}
    pinned={pinned}
    onTogglePin={onTogglePin}
    isDark={isDark}
  />
);

const PresetControls = ({
  presetOptions,
  activePresetName,
  onPresetChange,
  onResetToPreset,
  styles,
}: {
  presetOptions: readonly string[];
  activePresetName: string | undefined;
  onPresetChange: (presetName: string) => void;
  onResetToPreset: () => void;
  styles: PanelStyles;
}) =>
  presetOptions.length > 1 ? (
    <>
      <Dropdown
        label="Preset"
        options={presetOptions}
        value={activePresetName ?? ''}
        onChange={(v) => {
          onPresetChange(v);
        }}
        format={(v) => (v === '' ? 'custom' : v)}
        styles={styles}
      />
      <div style={styles.card}>
        <button
          type="button"
          style={styles.resetBtn}
          onClick={onResetToPreset}>
          Reset to Preset
        </button>
      </div>
    </>
  ) : null;

const ThemeColorControl = ({
  themeColors,
  currentThemeColor,
  onThemeColorChange,
  pinned,
  onTogglePin,
  styles,
  isDark,
}: {
  themeColors: readonly string[] | undefined;
  currentThemeColor: string | undefined;
  onThemeColorChange: ((color: string) => void) | undefined;
  pinned: boolean;
  onTogglePin: () => void;
  styles: PanelStyles;
  isDark: boolean;
}) =>
  themeColors && themeColors.length > 1 && onThemeColorChange ? (
    <Dropdown
      label="Theme"
      options={themeColors}
      value={currentThemeColor ?? ''}
      onChange={(v) => {
        onThemeColorChange(v);
      }}
      format={(v) => (v === '' ? 'none' : v)}
      styles={styles}
      pinned={pinned}
      onTogglePin={onTogglePin}
      isDark={isDark}
    />
  ) : null;

const SchemeControl = ({
  scheme,
  pinned,
  onTogglePin,
  styles,
  isDark,
}: {
  scheme: SchemeHook | undefined;
  pinned: boolean;
  onTogglePin: () => void;
  styles: PanelStyles;
  isDark: boolean;
}) =>
  scheme ? (
    <IconGroup
      label="Scheme"
      options={['system', 'light', 'dark'] as const}
      value={scheme.setting}
      onChange={(v) => {
        scheme.set(v);
      }}
      icon={modeIcon}
      styles={styles}
      isDark={isDark}
      pinned={pinned}
      onTogglePin={onTogglePin}
    />
  ) : null;

const PanelActions = ({
  styles,
  isDark,
  activeProfile,
  onProfileChange,
  copyStatus,
  onCopySnapshot,
  onRandomize,
  allStateKnobsExpanded,
  onToggleAllStates,
  onApplyDefaults,
  onClearKnobs,
}: {
  styles: PanelStyles;
  isDark: boolean;
  activeProfile: string;
  onProfileChange: (profileName: string) => void;
  copyStatus: CopyStatus;
  onCopySnapshot: () => Promise<void>;
  onRandomize: () => void;
  allStateKnobsExpanded: boolean;
  onToggleAllStates: () => void;
  onApplyDefaults: () => void;
  onClearKnobs: () => void;
}) => {
  const statesToggleLabel = allStateKnobsExpanded ? 'Collapse States' : 'Expand States';
  return (
    <div
      style={{
        ...styles.card,
        flexDirection: 'row' as const,
        gap: 6,
        flexWrap: 'wrap' as const,
      }}>
      {/* oxlint-disable-next-line github/a11y-no-title-attribute -- the hover title is this dev panel's tooltip for the select */}
      <select
        title="Design system profile"
        value={activeProfile}
        onChange={(e) => {
          onProfileChange(e.target.value);
        }}
        style={{
          ...styles.select,
          width: 'auto',
          fontSize: 11,
          opacity: activeProfile ? 1 : 0.6,
        }}>
        {profileNames.map((name) => (
          <option
            key={name}
            value={name}>
            {name || 'profile'}
          </option>
        ))}
      </select>
      <button
        type="button"
        style={{
          ...styles.resetBtn,
          ...copyButtonStatusStyle(copyStatus, isDark),
        }}
        onClick={() => {
          void onCopySnapshot();
        }}>
        {copyButtonLabels[copyStatus]}
      </button>
      <button
        type="button"
        style={styles.resetBtn}
        onClick={onRandomize}>
        Random
      </button>
      {/* oxlint-disable-next-line github/a11y-no-title-attribute -- the hover title is this dev panel's tooltip for icon-only controls */}
      <button
        type="button"
        style={styles.iconBtn(false)}
        onClick={onToggleAllStates}
        title={statesToggleLabel}
        aria-label={statesToggleLabel}>
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an inline <svg> cannot be an <img>; role="img" with a label names the icon
          role="img"
          aria-label="States">
          <title>{statesToggleLabel}</title>
          <path
            d="M2.5 4.5h7M2.5 8h7M2.5 11.5h7"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          <path
            d={allStateKnobsExpanded ? 'M12 10.5l-2-2 2-2' : 'M10 6.5l2 2-2 2'}
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {/* oxlint-disable-next-line github/a11y-no-title-attribute -- the hover title is this dev panel's tooltip for icon-only controls */}
      <button
        type="button"
        style={styles.iconBtn(false)}
        onClick={onApplyDefaults}
        title="Apply Defaults"
        aria-label="Apply Defaults">
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an inline <svg> cannot be an <img>; role="img" with a label names the icon
          role="img"
          aria-label="Defaults">
          <title>Apply Defaults</title>
          <path
            d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          <circle
            cx="5"
            cy="4.5"
            r="1.2"
            fill="currentColor"
          />
          <circle
            cx="8"
            cy="8"
            r="1.2"
            fill="currentColor"
          />
          <circle
            cx="11"
            cy="11.5"
            r="1.2"
            fill="currentColor"
          />
        </svg>
      </button>
      {/* oxlint-disable-next-line github/a11y-no-title-attribute -- the hover title is this dev panel's tooltip for icon-only controls */}
      <button
        type="button"
        style={styles.iconBtn(false)}
        onClick={onClearKnobs}
        title="Clear"
        aria-label="Clear">
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an inline <svg> cannot be an <img>; role="img" with a label names the icon
          role="img"
          aria-label="Clear">
          <title>Clear</title>
          <path
            d="M3.5 3.5l9 9M12.5 3.5l-9 9"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  );
};

// oxlint-disable-next-line react-doctor/no-giant-component -- the panel is one stateful surface over every knob; its controls share the state declared here
export const ThemeDevtoolsPanel = (props: ThemeDevtoolsPanelProps) => {
  const {
    useUserScheme,
    extraPresets,
    devtoolsTheme,
    themeColors,
    currentThemeColor,
    onThemeColorChange,
    tamaguiConfig,
  } = props;
  const [knobs, setKnobs, , setPreset, activePresetName] = useTheme();
  // oxlint-disable-next-line react/hooks -- useUserScheme is a stable prop for the panel's lifetime (the host either supplies it or not), never toggled between renders
  const scheme = useUserScheme?.();
  const isDark = devtoolsTheme !== 'light';
  const styles = useMemo(() => createStyles(isDark), [isDark]);
  const animationOptions = useMemo(() => ['none', ...extractAnimationNames(tamaguiConfig)], [tamaguiConfig]);

  // Knobs the user has set. Seeded from the knobs that differ from what the
  // active preset supplies, which is what the mp.ov.* cookies hold: core's
  // TanstackDevtools keys the shell on the scheme, so a Scheme click remounts
  // this panel, and a reload does the same.
  const [overrides, setOverrides] = useState<Set<string>>(() => initialOverrideKeys(knobs, activePresetName));
  const [activeProfile, setActiveProfile] = useState('');
  const {
    knobsRef,
    pinnedKnobs,
    setPinnedKnobs,
    expandedKnobs,
    setExpandedKnobs,
    toggleExpand,
    togglePin,
    allStateKnobsExpanded,
    handleToggleAllStates,
  } = useKnobDisclosure(knobs, setKnobs);

  const presetOptions = usePresetOptions(extraPresets);
  const {
    copyStatus,
    handleProfileChange,
    handleClearKnobs,
    handleApplyDefaults,
    handleResetToPreset,
    handlePresetChange,
    handleRandomize,
    handleCopySnapshot,
  } = usePanelActions({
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
  });

  useDevtoolsSchemeSync(devtoolsTheme, scheme);

  const { set, unset, setStateKnob, getOverride, getStateKnob } = useKnobEditing({
    knobs,
    setKnobs,
    knobsRef,
    overrides,
    setOverrides,
    activePresetName,
    activeProfile,
    setActiveProfile,
  });

  const stateRows = (
    knobKey: string,
    options: readonly string[],
    icon: (v: string, active: boolean, dark: boolean) => ReactNode,
  ) =>
    interactionStates.map((state) => (
      <StateSubRow
        key={state}
        stateName={stateDisplayLabels[state]}
        options={options}
        value={getStateKnob(state, knobKey)}
        onChange={(v) => {
          setStateKnob(state, knobKey, v);
        }}
        icon={icon}
        styles={styles}
        isDark={isDark}
      />
    ));

  /** The props every knob group shares: its override value, change/unset handlers and pin state. */
  const groupProps = <K extends keyof Knobs>(knob: K) => ({
    value: getOverride(knob),
    onChange: (v: Knobs[K]) => {
      set(knob, v);
    },
    styles,
    isDark,
    pinned: pinnedKnobs.has(knob),
    onTogglePin: () => {
      togglePin(knob);
    },
    onUnset: () => {
      unset(knob);
    },
  });

  /** The props that make a knob group collapsible, showing a sub-row per interaction state. */
  const expandProps = (
    knob: string,
    options: readonly string[],
    icon: (v: string, active: boolean, dark: boolean) => ReactNode,
  ) => ({
    expanded: expandedKnobs.has(knob),
    onToggleExpand: () => {
      toggleExpand(knob);
    },
    children: stateRows(knob, options, icon),
  });

  return (
    <div style={styles.panel}>
      {/* ── Knobs ── */}
      <div style={styles.knobsRow}>
        <PresetControls
          presetOptions={presetOptions}
          activePresetName={activePresetName}
          onPresetChange={handlePresetChange}
          onResetToPreset={handleResetToPreset}
          styles={styles}
        />
        <ThemeColorControl
          themeColors={themeColors}
          currentThemeColor={currentThemeColor}
          onThemeColorChange={onThemeColorChange}
          pinned={pinnedKnobs.has('color')}
          onTogglePin={() => {
            togglePin('color');
          }}
          styles={styles}
          isDark={isDark}
        />
        <SchemeControl
          scheme={scheme}
          pinned={pinnedKnobs.has('scheme')}
          onTogglePin={() => {
            togglePin('scheme');
          }}
          styles={styles}
          isDark={isDark}
        />
        <IconGroup
          label="Fill"
          options={Object.values(FillStyle)}
          icon={fillIcon}
          {...groupProps('fillStyle')}
          {...expandProps('fillStyle', Object.values(FillStyle), fillIcon)}
        />
        <IconGroup
          label="Size"
          options={Object.values(Size)}
          icon={sizeIcon}
          {...groupProps('size')}
        />
        <IconGroup
          label="Space"
          options={Object.values(Space)}
          icon={spaceIcon}
          {...groupProps('space')}
          {...expandProps('space', Object.values(Space), spaceIcon)}
        />
        <IconGroup
          label="Density"
          options={Object.values(Density)}
          icon={densityIcon}
          {...groupProps('density')}
        />
        <IconGroup
          label="Radius"
          options={Object.values(BorderRadius)}
          icon={borderRadiusIcon}
          {...groupProps('borderRadius')}
          {...expandProps('borderRadius', Object.values(BorderRadius), borderRadiusIcon)}
        />
        <IconGroup
          label="Smoothing"
          options={Object.values(CornerSmoothing)}
          icon={cornerSmoothingIcon}
          {...groupProps('cornerSmoothing')}
        />
        <IconGroup
          label="Border"
          options={Object.values(BorderWidth)}
          icon={borderWidthIcon}
          {...groupProps('borderWidth')}
          {...expandProps('borderWidth', Object.values(BorderWidth), borderWidthIcon)}
        />
        <IconGroup
          label="Elevation"
          options={Object.values(Elevation)}
          icon={elevationIconWrap}
          {...groupProps('elevation')}
          {...expandProps('elevation', Object.values(Elevation), elevationIconWrap)}
        />
        <IconGroup
          label="Text Accent"
          options={Object.values(TextAccent)}
          icon={textAccentIcon}
          {...groupProps('textAccent')}
          {...expandProps('textAccent', Object.values(TextAccent), textAccentIcon)}
        />
        <IconGroup
          label="Heading"
          options={Object.values(HeadingFont)}
          icon={headingFontIcon}
          {...groupProps('headingFont')}
          {...expandProps('headingFont', Object.values(HeadingFont), headingFontIcon)}
        />
        <IconGroup
          label="Body"
          options={Object.values(BodyFont)}
          icon={bodyFontIcon}
          {...groupProps('bodyFont')}
          {...expandProps('bodyFont', Object.values(BodyFont), bodyFontIcon)}
        />
        <IconGroup
          label="Weight"
          options={Object.values(FontWeight)}
          icon={fontWeightIcon}
          {...groupProps('fontWeight')}
          {...expandProps('fontWeight', Object.values(FontWeight), fontWeightIcon)}
        />
        <AnimationControl
          options={animationOptions}
          {...groupProps('animation')}
        />
        <IconGroup
          label="Label place"
          options={Object.values(FieldLabelPlacement)}
          icon={fieldLabelPlacementIcon}
          {...groupProps('fieldLabelPlacement')}
        />
        <IconGroup
          label="Required mark"
          options={Object.values(RequiredMarking)}
          icon={requiredMarkingIcon}
          {...groupProps('requiredMarking')}
        />
        <IconGroup
          label="Zebra"
          options={Object.values(TableZebra)}
          icon={tableZebraIcon}
          {...groupProps('tableZebra')}
        />
        <IconGroup
          label="Bulk bar"
          options={Object.values(BulkBarPlacement)}
          icon={bulkBarPlacementIcon}
          {...groupProps('bulkBarPlacement')}
        />
        <IconGroup
          label="Select all"
          options={Object.values(SelectAllScope)}
          icon={selectAllScopeIcon}
          {...groupProps('selectAllScope')}
        />
        <IconGroup
          label="Timestamp"
          options={Object.values(TimestampStyle)}
          icon={timestampStyleIcon}
          {...groupProps('timestampStyle')}
        />
        <IconGroup
          label="Disabled"
          options={Object.values(DisabledStyle)}
          icon={disabledStyleIcon}
          {...groupProps('disabledStyle')}
        />
        <IconGroup
          label="Autofocus"
          options={Object.values(FormAutofocus)}
          icon={formAutofocusIcon}
          {...groupProps('formAutofocus')}
        />
        <PanelActions
          styles={styles}
          isDark={isDark}
          activeProfile={activeProfile}
          onProfileChange={handleProfileChange}
          copyStatus={copyStatus}
          onCopySnapshot={handleCopySnapshot}
          onRandomize={handleRandomize}
          allStateKnobsExpanded={allStateKnobsExpanded}
          onToggleAllStates={handleToggleAllStates}
          onApplyDefaults={handleApplyDefaults}
          onClearKnobs={handleClearKnobs}
        />
      </div>

      {/* ── Color palette ── */}
      <ColorLineVisualizer
        knobs={knobs}
        isDark={isDark}
        themeColors={extractThemeTokenColors(tamaguiConfig, isDark ? 'dark' : 'light', currentThemeColor)}
        oppositeThemeColors={extractThemeTokenColors(tamaguiConfig, isDark ? 'light' : 'dark', currentThemeColor)}
        accentColors={extractThemeTokenColors(tamaguiConfig, isDark ? 'dark' : 'light', currentThemeColor, 'accent')}
        oppositeAccentColors={extractThemeTokenColors(
          tamaguiConfig,
          isDark ? 'light' : 'dark',
          currentThemeColor,
          'accent',
        )}
      />
    </div>
  );
};
