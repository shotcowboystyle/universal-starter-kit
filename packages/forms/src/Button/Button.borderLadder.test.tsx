// @vitest-environment jsdom

/**
 * The borderWidth knob reaches an outlined Button. The frame's
 * `outlined` styled variant used to hard-set `borderWidth: 1`, which beat
 * `borderWidth={resolvedBorderWidth}` on Tamagui prop order and pinned every
 * outlined Button at 1px while a filled one walked 0 / 0.5 / 1 / 2. The
 * resolver owns the floor: `none` under `fillStyle: outlined`
 * is the 0.5 hairline, and `large` is 2 for filled and outlined alike, so the
 * two keep the box parity the frame's comment promises.
 *
 * Assertions read the border-width the FRAME's own rules declare, the same
 * idiom as Button.filledBorder.test.tsx.
 */

import { renderWithProviders } from '@repo/test-utils';
import { Preset } from '@repo/theme';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { paintedDecl } from '../shared/painted-css.test-helper';

import { Button } from './index';

/** The painted declaration, `''` when none of `props` is set. */
const declared = (el: Element, props: string | readonly string[], state?: string): string =>
  paintedDecl(el, props, state) ?? '';

const STOPS = ['none', 'small', 'medium', 'large'] as const;

const edgeWidth = (): string => declared(screen.getByRole('button'), ['border-top-width', 'border-width']);

const renderAt = (stop: (typeof STOPS)[number], outlined: boolean): string => {
  renderWithProviders(
    <Preset overrides={{ fillStyle: outlined ? 'outlined' : 'filled', borderWidth: stop }}>
      <Button>Restart</Button>
    </Preset>,
  );
  const width = edgeWidth();
  cleanup();
  return width;
};

describe('Button borderWidth ladder', () => {
  afterEach(cleanup);

  it('outlined walks the ladder: hairline at none and small, 1 at medium, 2 at large', () => {
    expect(renderAt('none', true)).toBe('0.5px');
    expect(renderAt('small', true)).toBe('0.5px');
    expect(renderAt('medium', true)).toBe('1px');
    expect(renderAt('large', true)).toBe('2px');
  });

  it('outlined at none and at large no longer emit the same edge', () => {
    expect(renderAt('none', true)).not.toStrictEqual(renderAt('large', true));
  });

  it('filled walks the same ladder, chromeless at none', () => {
    expect(renderAt('none', false)).toBe('0px');
    expect(renderAt('small', false)).toBe('0.5px');
    expect(renderAt('medium', false)).toBe('1px');
    expect(renderAt('large', false)).toBe('2px');
  });

  it('the outlined prop and a filled sibling share one width at every stop', () => {
    for (const stop of STOPS) {
      renderWithProviders(
        <Preset overrides={{ borderWidth: stop }}>
          <Button outlined>Save draft</Button>
        </Preset>,
      );
      const outlined = edgeWidth();
      cleanup();
      renderWithProviders(
        <Preset overrides={{ borderWidth: stop }}>
          <Button>Publish</Button>
        </Preset>,
      );
      const filled = edgeWidth();
      cleanup();
      expect(outlined, stop).toBe(filled);
    }
  });
});
