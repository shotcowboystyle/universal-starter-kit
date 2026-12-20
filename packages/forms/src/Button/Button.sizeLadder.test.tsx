// @vitest-environment jsdom

/**
 * The painted Button, not the recipe source, matches the
 * measured Tamagui v5 table at $2/$3/$4/$6. Radius used to sit on the
 * borderRadius knob (flat 9px); it must step with the size token, and
 * default gap matches that table. Corner shape overrides preserve the
 * internal spacing rather than jamming or separating the icon and label.
 */

import { renderWithProviders } from '@repo/test-utils';
import { Preset } from '@repo/theme';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { paintedDecl } from '../shared/painted-css.test-helper';

import { Button } from './index';

const MEASURED = {
  '2': { paddingHorizontal: 7, fontSize: 12, radius: 5 },
  '3': { paddingHorizontal: 13, fontSize: 13, radius: 7 },
  '4': { paddingHorizontal: 18, fontSize: 14, radius: 9 },
  '6': { paddingHorizontal: 32, fontSize: 18, radius: 16 },
} as const;

const KNOB_STOPS = {
  none: 0,
  small: 5,
  medium: 9,
  large: 16,
  full: 50,
} as const;

const px = (el: Element, props: string | readonly string[]): number | null => {
  const value = paintedDecl(el, props);
  // oxlint-disable-next-line unicorn/prefer-number-coercion -- painted CSS lengths carry a unit suffix ("44px"); Number() would return NaN
  return value === undefined ? null : Number.parseFloat(value);
};

const RADIUS_TOKEN_PX = new Map<string, number>([
  ['0', 0],
  ['2', 5],
  ['3', 7],
  ['4', 9],
  ['5', 10],
  ['6', 16],
  ['12', 50],
]);

const RADIUS_TOKEN_VAR = /^var\(--[\w-]*radius-(?<tok>\d+)\)$/u;

/** Concrete px, or a `$radius.N` token var mapped through the house radius scale. */
const radiusPx = (el: HTMLElement): number | null => {
  const value = paintedDecl(el, ['border-top-left-radius', 'border-radius']);
  if (value === undefined) {
    return null;
  }
  const tok = RADIUS_TOKEN_VAR.exec(value)?.groups?.tok;
  // oxlint-disable-next-line unicorn/prefer-number-coercion -- painted CSS lengths carry a unit suffix ("44px"); Number() would return NaN
  return tok === undefined ? Number.parseFloat(value) : (RADIUS_TOKEN_PX.get(tok) ?? null);
};

const padXPx = (el: HTMLElement): number | null => px(el, ['padding-left', 'padding-inline']);

const gapPx = (el: HTMLElement): number | null => px(el, ['column-gap', 'gap']);

const labelPx = (el: HTMLElement): number | null => {
  for (const node of el.querySelectorAll('*')) {
    const n = px(node, 'font-size');
    if (n != null) {
      return n;
    }
  }
  return px(el, 'font-size');
};

const renderSize = (size: keyof typeof MEASURED) => {
  renderWithProviders(
    <Button
      size={size}
      icon={<span>i</span>}>
      Restart
    </Button>,
  );
  return screen.getByRole('button');
};

describe('painted Button size ladder', () => {
  afterEach(cleanup);

  it('padX, label and radius at $2/$3/$4/$6 match the reference table', () => {
    for (const token of ['2', '3', '4', '6'] as const) {
      const row = MEASURED[token];
      const frame = renderSize(token);
      expect(padXPx(frame), `${token} padX`).toBe(row.paddingHorizontal);
      expect(labelPx(frame), `${token} label`).toBe(row.fontSize);
      expect(radiusPx(frame), `${token} radius`).toBe(row.radius);
      cleanup();
    }
  });

  it('gap equals radius at every size step', () => {
    for (const token of ['2', '3', '4', '6'] as const) {
      const frame = renderSize(token);
      expect(gapPx(frame), `${token} gap`).toBe(MEASURED[token].radius);
      expect(gapPx(frame), `${token} gap==radius`).toBe(radiusPx(frame));
      cleanup();
    }
  });

  it('corner overrides preserve the measured internal gap', () => {
    for (const [stop, stopPx] of Object.entries(KNOB_STOPS) as [keyof typeof KNOB_STOPS, number][]) {
      renderWithProviders(
        <Preset overrides={{ borderRadius: stop }}>
          <Button
            size="4"
            icon={<span>i</span>}>
            Restart
          </Button>
        </Preset>,
      );
      const frame = screen.getByRole('button');
      expect(radiusPx(frame), `${stop} radius`).toBe(stopPx);
      expect(gapPx(frame), `${stop} gap`).toBe(MEASURED['4'].radius);
      cleanup();
    }
  });
});
