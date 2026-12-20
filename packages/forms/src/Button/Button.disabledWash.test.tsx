// @vitest-environment happy-dom

/**
 * DISABLED-VISIBLE: every intent Button reads disabled.
 *
 * The keepLabel wash paints the ACTIVE ramp's `$color3`/`$color6` with the
 * label on `$color11`. Error, warning and success parents are Radix ramps, so
 * step 3 is a pale wash far from their step-11 Button fill. The accent slot is
 * solid by palette shape (defaults/accent.ts): step 3 sat one lightness step
 * off the step-4 fill, measured ΔE 8.2 light and 2.5 dark, and the button
 * never read disabled. The sweep also caught light warning and success labels
 * at 4.48 and 4.27:1 on their own wash, since step 11 is only AA on steps 1-2.
 *
 * happy-dom cascades no Tamagui CSS, so this reads what the frame asks for:
 * the injected rule behind its own classes, and for a `var(--token)` rule the
 * house theme table of the scope that paints it.
 */

import {
  aaTextContrastRatio,
  createDefaultThemeConfig,
  createThemesBuilder,
  defaultAccentTheme,
  defaultBaseTheme,
  defaultBuilderOptions,
  measureContrast,
  normalizeToHex,
  Preset,
} from '@repo/theme';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { TamaguiProvider, YStack } from 'tamagui';
import { afterEach, describe, expect, it } from 'vitest';

import { paintedDecl } from '../shared/painted-css.test-helper';

import { Button } from './index';
import type { ButtonProps } from './index';

const houseConfig = createDefaultThemeConfig();
const houseThemes = createThemesBuilder(defaultBaseTheme, defaultAccentTheme, defaultBuilderOptions).themes();

const SCHEMES = ['light', 'dark'] as const;
const DISABLED_STYLES = ['keepLabel', 'dimWhole'] as const;
const VARIANTS: { name: string; props: Partial<ButtonProps> }[] = [
  { name: 'accent', props: { accent: true } },
  { name: 'theme="accent"', props: { theme: 'accent' } },
  { name: 'error', props: { error: true } },
  { name: 'warning', props: { warning: true } },
  { name: 'success', props: { success: true } },
];

/**
 * The disabled-visible fill threshold (a HYBRID dial). CIE76 ΔE between the enabled fill
 * and the disabled fill; the house intents land 57-92 once washed, the
 * accent measured 2.5-8.2 before the fix.
 */
const MIN_FILL_DELTA_E = 20;
const MIN_OPACITY_DELTA = 0.3;

const SCHEME_VARIANTS = SCHEMES.flatMap((scheme) => VARIANTS.map((variant) => ({ scheme, ...variant })));
const DELTA_MATRIX = SCHEMES.flatMap((scheme) =>
  DISABLED_STYLES.flatMap((disabledStyle) => VARIANTS.map((variant) => ({ scheme, disabledStyle, ...variant }))),
);

type Scheme = (typeof SCHEMES)[number];

const houseRender = (ui: ReactElement, scheme: Scheme, disabledStyle: string) =>
  render(
    <TamaguiProvider
      config={houseConfig.tamagui}
      defaultTheme={scheme}
      disableInjectCSS>
      <Preset overrides={{ disabledStyle: disabledStyle as 'keepLabel' | 'dimWhole' }}>
        <YStack backgroundColor="background">{ui}</YStack>
      </Preset>
    </TamaguiProvider>,
  );

/** The innermost Tamagui theme scope painting `el`, e.g. `accent_Button`. */
const scopeOf = (el: Element): string | null => {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const names = [...node.classList]
      .filter((c) => c.startsWith('t_') && c !== 't_sub_theme')
      .map((c) => c.slice(2))
      .filter((c) => c !== 'light' && c !== 'dark');
    if (names.length) {
      return names.toSorted((a, b) => b.length - a.length)[0];
    }
  }
  return null;
};

const resolveInScope = (value: string, scheme: Scheme, scope: string | null): string => {
  const token = /^var\(--(?<token>[\w-]+)\)$/u.exec(value)?.groups?.token;
  if (token === undefined) {
    return value;
  }
  const chain: string[] = [];
  if (scope !== null && scope !== '') {
    const parts = scope.split('_');
    for (let i = parts.length; i > 0; i -= 1) {
      chain.push(`${scheme}_${parts.slice(0, i).join('_')}`);
    }
  }
  chain.push(scheme);
  for (const name of chain) {
    const hit = houseThemes[name]?.[token];
    if (hit) {
      return hit;
    }
  }
  throw new Error(`--${token} resolves in none of ${chain.join(', ')}`);
};

/** What `el`'s own rules paint for `property`, resolved through its theme scope. */
const painted = (el: Element, property: string, scheme: Scheme): string => {
  const value = paintedDecl(el, property);
  if (value === undefined) {
    throw new Error(`${el.tagName} paints no ${property}`);
  }
  return resolveInScope(value.trim(), scheme, scopeOf(el));
};

const opacityOf = (el: Element): number => Number(paintedDecl(el, 'opacity') ?? 1);

const labF = (t: number) => (t > 216 / 24_389 ? Math.cbrt(t) : ((24_389 / 27) * t + 16) / 116);

const toLab = (color: string): [number, number, number] => {
  const hex = normalizeToHex(color);
  if (hex == null || hex === '') {
    throw new Error(`not an opaque color: ${color}`);
  }
  const lin = (i: number) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = [lin(1), lin(3), lin(5)];
  const x = labF((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = labF(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = labF((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};

const deltaE = (a: string, b: string): number => {
  const [p, q] = [toLab(a), toLab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

const measure = (scheme: Scheme, disabledStyle: string, props: Partial<ButtonProps>) => {
  houseRender(
    <>
      <Button {...props}>Enabled</Button>
      <Button
        {...props}
        disabled>
        Disabled
      </Button>
    </>,
    scheme,
    disabledStyle,
  );
  const enabledLabel = screen.getByText('Enabled');
  const disabledLabel = screen.getByText('Disabled');
  const enabled = enabledLabel.closest('[role=button]')!;
  const disabled = disabledLabel.closest('[role=button]')!;
  const enabledFill = painted(enabled, 'background-color', scheme);
  const disabledFill = painted(disabled, 'background-color', scheme);
  const labelInk = painted(disabledLabel, 'color', scheme);
  return {
    enabledFill,
    disabledFill,
    labelInk,
    fillDeltaE: deltaE(enabledFill, disabledFill),
    opacityDelta: opacityOf(enabled) - opacityOf(disabled),
    labelContrast: measureContrast({ foreground: labelInk, background: disabledFill }).ratio,
  };
};

describe('a disabled intent Button differs from its enabled twin', () => {
  afterEach(cleanup);

  it.each(DELTA_MATRIX)(
    `$scheme $disabledStyle $name: fill ΔE ≥ ${MIN_FILL_DELTA_E} or opacity delta ≥ ${MIN_OPACITY_DELTA}`,
    ({ scheme, disabledStyle, props }) => {
      const m = measure(scheme, disabledStyle, props);
      const detail = `${m.enabledFill} -> ${m.disabledFill}: ΔE ${m.fillDeltaE.toFixed(1)}, opacity delta ${m.opacityDelta}`;
      expect(m.fillDeltaE >= MIN_FILL_DELTA_E || m.opacityDelta >= MIN_OPACITY_DELTA, detail).toBe(true);
    },
  );
});

describe('keepLabel keeps the disabled label ≥ 4.5:1 on its own fill', () => {
  afterEach(cleanup);

  it.each(SCHEME_VARIANTS)('$scheme $name', ({ scheme, props }) => {
    const m = measure(scheme, 'keepLabel', props);
    expect(
      m.labelContrast,
      `${m.labelInk} on ${m.disabledFill}: ${m.labelContrast.toFixed(2)}:1`,
    ).toBeGreaterThanOrEqual(aaTextContrastRatio);
  });
});
