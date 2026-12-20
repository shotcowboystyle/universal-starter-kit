import { paintedDecl } from '@repo/forms/src/shared/painted-css.test-helper.ts';
/**
 * House Button shadow (KNOB-TOTALITY, curated surface).
 *
 * The curated ./tamagui.ts used to re-export `Button` raw, so every
 * components-imported Button was knob-dead (9px radius survivors at
 * `borderRadius: none`). The bare
 * name now rides ./Button.tsx (thin prop-compat shim over the knob-correct
 * forms Button). This spec locks:
 *
 *  1. knob fragments reach the frame through the components export —
 *     radius none → 0 token / full → 12 token, elevation none → flat —
 *     for default + chromeless, while `circular` stays the consumer SHAPE
 *     eject (keeps its 100000px circle at `none`, owner ruling 2026-08-13);
 *  2. raw-tamagui prop-compat: `variant="outlined"` renders identically to
 *     the house `outlined` prop (pre-shadow consumers keep their look);
 *  3. pass-through sanity: consumer props still eject last, presses fire,
 *     and the Button.Text / Button.Icon statics stay available.
 *
 * happy-dom cannot cascade tamagui's class CSS, so assertions read the
 * declarations the frame's own rules paint (`var(--c-radius-N)` radius,
 * box-shadow, px height) — the forms Button.radiusKnob.test.tsx technique.
 */
import { renderWithProviders } from '@repo/test-utils';
import { Preset } from '@repo/theme';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { Button as TamaguiButton } from 'tamagui';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Button } from './Button';

const pkg = await import('./index');

/** The radius the frame's own rules paint (`var(--c-radius-0)`, `100000px`), as a one-item list. */
const frameRadiusClasses = (): string[] => {
  const radius = paintedDecl(screen.getByRole('button'), ['border-top-left-radius', 'border-radius']);
  return radius === undefined ? [] : [radius];
};

const frameShadow = (): string => {
  const frame = screen.getByRole('button');
  return frame.style.boxShadow || (paintedDecl(frame, 'box-shadow') ?? '');
};

/** Read the rendered button's painted height back as px (see the size-knob spec). */
const heightOf = () => {
  const height = paintedDecl(screen.getByRole('button'), 'height');
  expect(height).toMatch(/^\d+(?:\.\d+)?px$/u);
  // oxlint-disable-next-line unicorn/prefer-number-coercion -- painted CSS lengths carry a unit suffix ("44px"); Number() would return NaN
  return Number.parseFloat(height!);
};

describe('components Button export identity', () => {
  afterEach(cleanup);

  it('the barrel serves the house shadow, not the raw tamagui primitive', () => {
    expect(pkg.Button).toBe(Button);
    expect(pkg.Button).not.toBe(TamaguiButton);
    expect(pkg.TamaguiButton).toBe(TamaguiButton);
  });

  it('keeps the Button.Text / Button.Icon statics', () => {
    expect(Button.Text).toBeDefined();
    expect(Button.Icon).toBeDefined();
  });
});

describe('components Button — borderRadius knob reaches the frame', () => {
  afterEach(cleanup);

  it('default squares at none and follows the scale to full', () => {
    renderWithProviders(
      <Preset overrides={{ borderRadius: 'none' }}>
        <Button>Save</Button>
      </Preset>,
    );
    expect(frameRadiusClasses()).toStrictEqual(['var(--c-radius-0)']);
    expect(screen.getByRole('button').dataset.radiusClass).toBeUndefined();
    cleanup();

    renderWithProviders(
      <Preset overrides={{ borderRadius: 'full' }}>
        <Button>Save</Button>
      </Preset>,
    );
    expect(frameRadiusClasses()).toStrictEqual(['var(--c-radius-12)']);
  });

  it('chromeless squares at none (chrome removed, knobs still tracked)', () => {
    renderWithProviders(
      <Preset overrides={{ borderRadius: 'none' }}>
        <Button chromeless>Save</Button>
      </Preset>,
    );
    expect(frameRadiusClasses()).toStrictEqual(['var(--c-radius-0)']);
  });

  it('circular stays the consumer shape eject: round even at none, no inline override', () => {
    renderWithProviders(
      <Preset overrides={{ borderRadius: 'none' }}>
        <Button
          circular
          icon={<span>x</span>}
          aria-label="Favorite"
        />
      </Preset>,
    );
    const frame = screen.getByRole('button');
    expect(frameRadiusClasses()).toStrictEqual(['100000px']);
    expect(frame.style.borderRadius).toBe('');
    expect(frame.dataset.radiusClass).toBe('R-IDENTITY');
    expect(frame.dataset.radiusPart).toBe('circular Button');
  });

  it('consumer borderRadius prop wins last over the knob fragment', () => {
    renderWithProviders(
      <Preset overrides={{ borderRadius: 'none' }}>
        <Button borderRadius="6">Save</Button>
      </Preset>,
    );
    expect(frameRadiusClasses()).toStrictEqual(['var(--c-radius-6)']);
  });
});

describe('components Button — elevation and size knobs reach the frame', () => {
  afterEach(cleanup);

  it('elevation none renders flat; large casts a shadow', () => {
    renderWithProviders(
      <Preset overrides={{ elevation: 'none' }}>
        <Button>Save</Button>
      </Preset>,
    );
    expect(frameShadow()).toBe('');
    cleanup();

    renderWithProviders(
      <Preset overrides={{ elevation: 'large' }}>
        <Button>Save</Button>
      </Preset>,
    );
    expect(frameShadow()).not.toBe('');
  });

  it('size knob drives the frame height', () => {
    // The generated size recipes resolve a control height to a concrete px
    // atom, not a `$size` token class — asserting `_h-t-size-N` tested the
    // pre-recipe emission shape, not the knob. Read the height back instead:
    // small/medium/large must be three distinct, ascending heights.
    const heights: number[] = [];
    for (const size of ['small', 'medium', 'large'] as const) {
      renderWithProviders(
        <Preset overrides={{ size }}>
          <Button>Save</Button>
        </Preset>,
      );
      heights.push(heightOf());
      cleanup();
    }
    expect(heights[0]).toBeLessThan(heights[1]);
    expect(heights[1]).toBeLessThan(heights[2]);
  });
});

describe('components Button — raw-tamagui prop-compat', () => {
  afterEach(cleanup);

  it('variant="outlined" renders the same frame as the house outlined prop', () => {
    renderWithProviders(<Button variant="outlined">Compat</Button>);
    const viaVariant = screen.getByRole('button').className;
    cleanup();

    renderWithProviders(<Button outlined>Compat</Button>);
    const viaHouse = screen.getByRole('button').className;
    expect(viaVariant).toBe(viaHouse);
  });

  it('an explicit outlined={false} beats variant (explicit house prop wins)', () => {
    renderWithProviders(
      <Button
        variant="outlined"
        outlined={false}>
        Compat
      </Button>,
    );
    const withEject = screen.getByRole('button').className;
    cleanup();

    renderWithProviders(<Button>Compat</Button>);
    expect(withEject).toBe(screen.getByRole('button').className);
  });

  it('presses fire through the shim', () => {
    const onPress = vi.fn<() => void>();
    renderWithProviders(<Button onPress={onPress}>Go</Button>);
    fireEvent.click(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledOnce();
  });

  it('testID and aria pass through to the frame', () => {
    renderWithProviders(
      <Button
        testID="shadow-btn"
        aria-label="Shadow">
        Go
      </Button>,
    );
    const frame = screen.getByRole('button');
    expect(frame.dataset.testid).toBe('shadow-btn');
    expect(frame.getAttribute('aria-label')).toBe('Shadow');
  });
});
