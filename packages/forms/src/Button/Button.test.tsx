// @vitest-environment jsdom

/**
 * SIZE-RECIPE (Button arm): medium/$4 paints at 44px — since
 * the recipe table IS the measured Tamagui $size ramp ($4/$true = 44), so
 * the recipe fragment and the raw token finally agree. Radius steps with
 * the size token; the borderRadius knob is an override, not a
 * flat 9px across heights. Assertions read the height/radius the frame's
 * own rules declare.
 *
 * Desktop/jsdom: the touch floor (control.height >= 44) does not fire here;
 * at $4 it is a no-op anyway (desktop 44 = floor 44, touch lifts to 48).
 * Height must come from the recipe fragment (concrete px), never a token.
 */

import { renderWithProviders } from '@repo/test-utils';
import { Preset } from '@repo/theme';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { __resetDevWarnSeen } from '../shared/dev-warn';
import { paintedDecl } from '../shared/painted-css.test-helper';

import { Button } from './index';

/** The painted declaration, `''` when none of `props` is set. */
const declared = (el: Element, props: string | readonly string[], state?: string): string =>
  paintedDecl(el, props, state) ?? '';

const height = (el: HTMLElement): string => declared(el, 'height');
const radius = (el: HTMLElement): string => declared(el, ['border-top-left-radius', 'border-radius']);
// oxlint-disable-next-line unicorn/prefer-number-coercion -- painted CSS lengths carry a unit suffix ("44px"); Number() would return NaN
const paddingPx = (el: HTMLElement): number => Number.parseFloat(declared(el, ['padding-left', 'padding-inline']));

describe('Button SIZE-RECIPE', () => {
  afterEach(cleanup);

  it('desktop/jsdom medium height is the measured 44 from the recipe, not the token class', () => {
    renderWithProviders(<Button>Save</Button>);
    const frame = screen.getByRole('button');
    expect(height(frame)).toBe('44px');
  });

  it('radius steps with the size token', () => {
    renderWithProviders(
      <Preset overrides={{ size: 'small' }}>
        <Button>Save</Button>
      </Preset>,
    );
    const small = screen.getByRole('button');
    expect(height(small)).toBe('36px');
    const smallRadius = radius(small);
    cleanup();

    renderWithProviders(
      <Preset overrides={{ size: 'large' }}>
        <Button>Save</Button>
      </Preset>,
    );
    const large = screen.getByRole('button');
    expect(height(large)).toBe('52px');
    const largeRadius = radius(large);

    expect(smallRadius).not.toBe('');
    expect(largeRadius).not.toBe('');
    expect(smallRadius).not.toBe(largeRadius);
  });

  it('recipeFamily controlCompact has smaller padding than control at the same size token', () => {
    renderWithProviders(<Button>Save</Button>);
    const control = screen.getByRole('button');
    expect(height(control)).toBe('44px');
    const controlPad = paddingPx(control);
    cleanup();

    renderWithProviders(<Button recipeFamily="controlCompact">Save</Button>);
    const compact = screen.getByRole('button');
    const compactPad = paddingPx(compact);
    expect(height(compact)).toBe('44px');
    expect(compactPad).toBeLessThan(controlPad);
  });
});

describe('Button sizeRecipeEscape', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    __resetDevWarnSeen();
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
    __resetDevWarnSeen();
    cleanup();
  });

  it('warns when numeric height is passed without sizeRecipeEscape', () => {
    renderWithProviders(<Button height={40}>Save</Button>);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('size-recipe-escape'));
    expect(height(screen.getByRole('button'))).toBe('44px');
  });

  it('sizeRecipeEscape suppresses the numeric-height warn', () => {
    renderWithProviders(
      <Button
        height={40}
        sizeRecipeEscape="toolbar chrome match">
        Save
      </Button>,
    );
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('size-recipe-escape'));
  });
});
