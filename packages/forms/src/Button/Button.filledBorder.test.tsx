// @vitest-environment jsdom

/**
 * A filled Button keeps a 1px
 * TRANSPARENT border so filled and outlined share box geometry, and only
 * the outlined variant paints `$borderColor` (tamagui-rendered-reference
 * §6.1). Assertions read the border-color / border-width / height the
 * FRAME's own rules declare.
 */

import { renderWithProviders } from '@repo/test-utils';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { paintedDecl } from '../shared/painted-css.test-helper';

import { Button } from './index';

/** The painted declaration, `''` when none of `props` is set. */
const declared = (el: Element, props: string | readonly string[], state?: string): string =>
  paintedDecl(el, props, state) ?? '';

const frame = (): HTMLElement => screen.getByRole('button');

const edgeColor = (el: HTMLElement): string[] =>
  ['top', 'right', 'bottom', 'left'].map((side) => declared(el, [`border-${side}-color`, 'border-color']));
const box = (el: HTMLElement): string[] => [
  declared(el, 'height'),
  declared(el, ['border-top-width', 'border-width']),
  declared(el, ['padding-left', 'padding-inline']),
  declared(el, ['padding-right', 'padding-inline']),
];
const TRANSPARENT_EDGE = ['transparent', 'transparent', 'transparent', 'transparent'];
const PAINTED_EDGE = Array.from({ length: 4 }, () => 'var(--borderColor)');

describe('Button filled border is transparent', () => {
  afterEach(cleanup);

  it('filled paints no visible edge; outlined does; boxes match', () => {
    renderWithProviders(<Button>Filled</Button>);
    const filled = frame();
    expect(edgeColor(filled)).toStrictEqual(TRANSPARENT_EDGE);
    expect(declared(filled, ['border-top-width', 'border-width'])).toBe('1px');
    const filledBox = box(filled);
    cleanup();

    renderWithProviders(<Button outlined>Outlined</Button>);
    const outlined = frame();
    expect(edgeColor(outlined)).toStrictEqual(PAINTED_EDGE);
    expect(box(outlined)).toStrictEqual(filledBox);
  });

  it('intent filled Buttons keep the invisible 1px edge', () => {
    renderWithProviders(<Button error>Destroy</Button>);
    const filled = frame();
    expect(edgeColor(filled)).toStrictEqual(TRANSPARENT_EDGE);
    expect(declared(filled, ['border-top-width', 'border-width'])).toBe('1px');
    expect(declared(filled, 'height')).toBe('44px');
    cleanup();

    renderWithProviders(
      <Button
        outlined
        error>
        Destroy
      </Button>,
    );
    const outlined = frame();
    expect(edgeColor(outlined)).toStrictEqual(PAINTED_EDGE);
    expect(declared(outlined, ['border-top-width', 'border-width'])).toBe('1px');
    expect(declared(outlined, 'height')).toBe('44px');
  });
});
