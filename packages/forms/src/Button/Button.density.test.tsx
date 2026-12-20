// @vitest-environment jsdom

/**
 * The density knob and the `compact` PROP must land the
 * SAME padX. Height stays 44 at both stops — density moves space, not size.
 *
 * The internals come from the size recipe, so density picks
 * the recipe FAMILY (`control` -> `controlCompact`) and never subtracts a
 * hand-set delta. The delta drifted from the generated table at every token
 * but `$4`, and at `$2` it INVERTED — `max(8, 7 - 2)` painted a compact
 * Button 8px wider than the comfortable 7px one.
 */

import { renderWithProviders } from '@repo/test-utils';
import { Preset, recipeFamilies } from '@repo/theme';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { paintedDecl } from '../shared/painted-css.test-helper';

import { Button, buttonDensityFamily, resolveButtonSizeRecipe } from './index';

/** The painted declaration, `''` when none of `props` is set. */
const declared = (el: Element, props: string | readonly string[], state?: string): string =>
  paintedDecl(el, props, state) ?? '';

const sizes = ['2', '3', '4'] as const;

// oxlint-disable-next-line unicorn/prefer-number-coercion -- painted CSS lengths carry a unit suffix ("44px"); Number() would return NaN
const pxOf = (value: string): number | null => (value === '' ? null : Number.parseFloat(value));
const paddingPx = (el: HTMLElement): number | null => pxOf(declared(el, ['padding-left', 'padding-inline']));
const gapPx = (el: HTMLElement): number | null => pxOf(declared(el, ['column-gap', 'gap']));

const renderProp = (size: (typeof sizes)[number]) => {
  renderWithProviders(
    <Button
      compact
      size={size}
      icon={<span>i</span>}>
      Save
    </Button>,
  );
  return screen.getByRole('button');
};

const renderKnob = (size: (typeof sizes)[number]) => {
  renderWithProviders(
    <Preset overrides={{ density: 'compact' }}>
      <Button
        size={size}
        icon={<span>i</span>}>
        Save
      </Button>
    </Preset>,
  );
  return screen.getByRole('button');
};

const renderComfortable = (size: (typeof sizes)[number]) => {
  renderWithProviders(
    <Button
      size={size}
      icon={<span>i</span>}>
      Save
    </Button>,
  );
  return screen.getByRole('button');
};

describe('Button density knob = compact PROP', () => {
  afterEach(cleanup);

  it('compact PROP and density:compact knob land the SAME padX', () => {
    const viaProp = renderProp('4');
    const propPad = paddingPx(viaProp);
    expect(viaProp.dataset.mpDensity).toBe('compact');
    expect(propPad).toBe(16);
    cleanup();

    const viaKnob = renderKnob('4');
    expect(viaKnob.dataset.mpDensity).toBe('compact');
    expect(paddingPx(viaKnob)).toBe(propPad);
    expect(paddingPx(viaKnob)).toBe(16);
  });

  it('both channels land the SAME padX at every size step, not just $4', () => {
    for (const size of sizes) {
      const viaProp = paddingPx(renderProp(size));
      cleanup();
      const viaKnob = paddingPx(renderKnob(size));
      cleanup();
      expect(viaKnob, `padX at ${size}`).toBe(viaProp);
    }
  });

  it('height stays 44 at comfortable and compact density stops', () => {
    const comfortable = renderComfortable('4');
    expect(comfortable.dataset.mpButtonHeight).toBe('44');
    expect(declared(comfortable, 'height')).toBe('44px');
    expect(paddingPx(comfortable)).toBe(18);
    cleanup();

    const viaKnob = renderKnob('4');
    expect(viaKnob.dataset.mpButtonHeight).toBe('44');
    expect(declared(viaKnob, 'height')).toBe('44px');
    cleanup();

    const viaProp = renderProp('4');
    expect(viaProp.dataset.mpButtonHeight).toBe('44');
    expect(declared(viaProp, 'height')).toBe('44px');
  });

  it('density never changes the painted height at any size step', () => {
    for (const size of sizes) {
      const relaxed = renderComfortable(size).dataset.mpButtonHeight;
      cleanup();
      const tight = renderKnob(size).dataset.mpButtonHeight;
      cleanup();
      expect(tight, `height at ${size}`).toBe(relaxed);
    }
  });
});

describe('Button density comes from the recipe family', () => {
  afterEach(cleanup);

  it('density picks the family, it does not subtract from the recipe', () => {
    expect(buttonDensityFamily('control', true)).toBe('controlCompact');
    expect(buttonDensityFamily('control', false)).toBe('control');
    // An explicit controlCompact consumer (Chip) does not tighten twice.
    expect(buttonDensityFamily('controlCompact', true)).toBe('controlCompact');
  });

  it('compact padX is the generated controlCompact table, at every size', () => {
    for (const size of sizes) {
      const expected = resolveButtonSizeRecipe(size, 'controlCompact').paddingHorizontal;
      const viaKnob = paddingPx(renderKnob(size));
      cleanup();
      expect(viaKnob, `padX at ${size}`).toBe(expected);
    }
  });

  it('compact is never WIDER than comfortable — the $2 inversion stays fixed', () => {
    for (const size of sizes) {
      const relaxed = paddingPx(renderComfortable(size)) ?? 0;
      cleanup();
      const tight = paddingPx(renderKnob(size)) ?? 0;
      cleanup();
      expect(tight, `padX at ${size}`).toBeLessThan(relaxed);
    }
  });

  it('the inner gap stays the recipe gap — gap == radius at both stops', () => {
    for (const size of sizes) {
      const radius = recipeFamilies.controlCompact.radii[size];
      const relaxed = gapPx(renderComfortable(size));
      cleanup();
      const tight = gapPx(renderKnob(size));
      cleanup();
      expect(tight, `gap at ${size}`).toBe(resolveButtonSizeRecipe(size, 'controlCompact').gap);
      expect(tight, `gap == radius at ${size}`).toBe(radius);
      expect(relaxed, `comfortable gap at ${size}`).toBe(resolveButtonSizeRecipe(size, 'control').gap);
    }
  });
});
