// @vitest-environment jsdom

/**
 * The `fontWeight` knob must reach the Button LABEL. A literal
 * `fontWeight="400"` sat after the `knobProps.body` spread and pinned the
 * label at 400 in both schemes, while Input and Select moved to 700 off the
 * same knob. The knob family rules already say
 * `button | ... | fonts honor`, so the render was the thing that was wrong.
 *
 * The weight is read off the TEXT NODE, not the frame — the frame reported
 * 400 either way, which is how the defect survived. The rendered value is the
 * font-weight the text node's own rules declare; it is the knob's only when
 * the prop survived the merge, which is the thing under test. Same
 * measurement Button.labelInk.test.tsx uses.
 */

import { renderWithProviders } from '@repo/test-utils';
import { Preset } from '@repo/theme';
import { cleanup, screen } from '@testing-library/react';
import { Theme } from 'tamagui';
import { afterEach, describe, expect, it } from 'vitest';

import { paintedDecl } from '../shared/painted-css.test-helper';

import { Button } from './index';

/** The painted declaration, `''` when none of `props` is set. */
const declared = (el: Element, props: string | readonly string[], state?: string): string =>
  paintedDecl(el, props, state) ?? '';

const SCHEMES = ['light', 'dark'] as const;

const inkWeight = (el: HTMLElement): string => declared(el, 'font-weight');

const labelNode = (fontWeight: 'regular' | 'bold', scheme: (typeof SCHEMES)[number], label: string): HTMLElement => {
  renderWithProviders(
    <Theme name={scheme}>
      <Preset overrides={{ fontWeight }}>
        <Button>{label}</Button>
      </Preset>
    </Theme>,
  );
  const node = screen.getByText(label);
  expect(node.tagName).not.toBe('BUTTON');
  return node;
};

describe('Button fontWeight knob', () => {
  afterEach(cleanup);

  it.each(SCHEMES)('%s: bold takes the label to 700', (scheme) => {
    const node = labelNode('bold', scheme, `bold-${scheme}`);
    expect(inkWeight(node)).toBe('700');
  });

  it.each(SCHEMES)('%s: regular keeps the label at 400', (scheme) => {
    const node = labelNode('regular', scheme, `regular-${scheme}`);
    expect(inkWeight(node)).toBe('400');
  });

  it.each(SCHEMES)('%s: the size variant never leaks 500/600 at either stop', (scheme) => {
    for (const stop of ['regular', 'bold'] as const) {
      const node = labelNode(stop, scheme, `leak-${stop}-${scheme}`);
      expect(['400', '700']).toContain(inkWeight(node));
    }
  });
});
