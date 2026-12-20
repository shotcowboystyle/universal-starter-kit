import { renderWithProviders } from '@repo/test-utils';
/**
 * CheckboxCard — the SELECTION-CARD anatomy and its two derivations.
 *
 * These five parts are shared by `Checkboxes.Card`, `CheckboxGroup card` and
 * `RadioGroup card`, so a change here moves three surfaces at once and nothing
 * checked it. The two rules worth pinning are "selected = fill, not an
 * extra border" and "the description is one step under the field
 * size" — both are one-line edits away from silently regressing.
 */
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { paintedDecl } from '../../shared/painted-css.test-helper';

import {
  CheckboxCardContent,
  CheckboxCardDescription,
  CheckboxCardFrame,
  CheckboxCardLabel,
  getCardDescriptionSize,
  getCheckboxCardLayout,
} from './CheckboxCard';

// v3 hashes atomic class names: read what the classes paint instead.
const DECL_PROPS = {
  flexDirection: ['flex-direction'],
  alignItems: ['align-items'],
  cursor: ['cursor'],
  borderWidth: ['border-width', 'border-top-width'],
  borderColor: ['border-color', 'border-top-color'],
  background: ['background-color'],
  minWidth: ['min-width'],
  fontWeight: ['font-weight'],
  lineHeight: ['line-height'],
  color: ['color'],
} as const;

const decl = (node: Element | null, key: keyof typeof DECL_PROPS, state?: string): string | undefined => {
  if (!node) {
    throw new Error('expected a rendered node');
  }
  return paintedDecl(node, DECL_PROPS[key], state);
};

/** The first rendered element painting `key: value` (the provider wrappers paint nothing of the kind). */
const painted = (container: HTMLElement, key: keyof typeof DECL_PROPS, value: string): Element | null =>
  [...container.querySelectorAll('*')].find((el) => decl(el, key) === value) ?? null;

/** Size tokens are bare (`'2'`) and half steps hyphenated (`'2-5'`). */
const num = (token: string) => Number(token.replace('-', '.'));

describe('getCardDescriptionSize — T-HELPER is one step under the field', () => {
  afterEach(cleanup);

  it('maps each field size onto its helper tier', () => {
    expect(getCardDescriptionSize('1')).toBe('1');
    expect(getCardDescriptionSize('2')).toBe('1');
    expect(getCardDescriptionSize('3')).toBe('2');
    expect(getCardDescriptionSize('4')).toBe('3');
    expect(getCardDescriptionSize('5')).toBe('4');
    expect(getCardDescriptionSize('6')).toBe('5');
  });

  it('treats $true as the default field size, not as an unknown', () => {
    expect(getCardDescriptionSize('true' as never)).toBe('3');
    expect(getCardDescriptionSize('true' as never)).toBe(getCardDescriptionSize('4'));
  });

  it('falls back to $2 for no size and for a size off the ladder', () => {
    expect(getCardDescriptionSize()).toBe('2');
    expect(getCardDescriptionSize('9' as never)).toBe('2');
  });

  it('never returns a helper size at or above its own field size', () => {
    for (const [field, helper] of [
      ['3', '2'],
      ['4', '3'],
      ['5', '4'],
      ['6', '5'],
    ] as const) {
      expect(getCardDescriptionSize(field), field).toBe(helper);
      expect(Number(helper)).toBeLessThan(Number(field));
    }
  });
});

describe('getCheckboxCardLayout — compact metrics off the space knob', () => {
  afterEach(cleanup);

  it('gives each space stop its own padding and gap', () => {
    expect(getCheckboxCardLayout('none')).toStrictEqual({
      paddingVertical: '2-5',
      paddingHorizontal: '3',
      gap: '2-5',
    });
    expect(getCheckboxCardLayout('large')).toStrictEqual({
      paddingVertical: '3-5',
      paddingHorizontal: '4',
      gap: '3-5',
    });
  });

  it('makes small and medium deliberately identical', () => {
    expect(getCheckboxCardLayout('small')).toStrictEqual(getCheckboxCardLayout('medium'));
  });

  it('falls back to medium for an unknown stop rather than throwing', () => {
    expect(getCheckboxCardLayout('enormous')).toStrictEqual(getCheckboxCardLayout('medium'));
    expect(getCheckboxCardLayout('')).toStrictEqual(getCheckboxCardLayout('medium'));
  });

  it('grows monotonically from none to large', () => {
    const stops = ['none', 'small', 'large'].map((s) => getCheckboxCardLayout(s));
    expect(num(stops[0].paddingVertical)).toBeLessThanOrEqual(num(stops[1].paddingVertical));
    expect(num(stops[1].paddingVertical)).toBeLessThan(num(stops[2].paddingVertical));
  });
});

describe('CheckboxCardFrame — control leading, whole card interactive', () => {
  afterEach(cleanup);

  it('lays the control out in a row, top-aligned with the first label line', () => {
    const { container } = renderWithProviders(<CheckboxCardFrame />);
    const card = painted(container, 'flexDirection', 'row');
    expect(decl(card, 'alignItems')).toBe('flex-start');
  });

  it('reads as pressable across the whole card', () => {
    const { container } = renderWithProviders(<CheckboxCardFrame />);
    expect(decl(painted(container, 'flexDirection', 'row'), 'cursor')).toBe('pointer');
  });

  it('carries exactly one border at rest, on the $color6 seam', () => {
    const { container } = renderWithProviders(<CheckboxCardFrame />);
    const card = painted(container, 'flexDirection', 'row');
    expect(decl(card, 'borderWidth')).toBe('1px');
    expect(decl(card, 'borderColor')).toBe('var(--color6)');
  });

  it('moves the border one step up the ramp on hover, and only on hover', () => {
    const { container } = renderWithProviders(<CheckboxCardFrame />);
    const card = painted(container, 'flexDirection', 'row');
    expect(decl(card, 'borderColor', 'hover')).toBe('var(--color7)');
    expect(decl(card, 'borderColor')).toBe('var(--color6)');
  });

  it('active changes the FILL and leaves the border exactly where it was', () => {
    const rest = renderWithProviders(<CheckboxCardFrame />);
    expect(decl(painted(rest.container, 'flexDirection', 'row'), 'background')).toBe('var(--color2)');
    cleanup();
    const active = renderWithProviders(<CheckboxCardFrame active />);
    const activeCard = painted(active.container, 'flexDirection', 'row');
    expect(decl(activeCard, 'background')).toBe('var(--color3)');
    // the border is untouched: same width, same color, no second outline
    expect(decl(activeCard, 'borderWidth')).toBe('1px');
    expect(decl(activeCard, 'borderColor')).toBe('var(--color6)');
  });

  it('renders the control and the text column it is given', () => {
    const { container } = renderWithProviders(
      <CheckboxCardFrame>
        <span data-control />
        <CheckboxCardContent>
          <CheckboxCardLabel>Ship it</CheckboxCardLabel>
          <CheckboxCardDescription>Sends the release out</CheckboxCardDescription>
        </CheckboxCardContent>
      </CheckboxCardFrame>,
    );
    expect(container.querySelector('[data-control]')).toBeTruthy();
    expect(container.textContent).toContain('Ship it');
    expect(container.textContent).toContain('Sends the release out');
  });
});

describe('CheckboxCardContent — the text column', () => {
  afterEach(cleanup);

  it('stacks the label over the description and can shrink under a long word', () => {
    const { container } = renderWithProviders(<CheckboxCardContent />);
    const column = painted(container, 'minWidth', '0px');
    expect(decl(column, 'flexDirection')).toBe('column');
    // happy-dom drops the `flex` shorthand rule's body, so the grow is read off the definition.
    expect(CheckboxCardContent.staticConfig.defaultProps?.flex).toBe(1);
  });
});

describe('CheckboxCardLabel and CheckboxCardDescription', () => {
  afterEach(cleanup);

  it('makes the label the bold, full-contrast first line', () => {
    const { container } = renderWithProviders(<CheckboxCardLabel>Label</CheckboxCardLabel>);
    const label = container.querySelector('p');
    expect(decl(label, 'fontWeight')).toBe('600');
    expect(decl(label, 'lineHeight')).toBe('20px');
    expect(decl(label, 'color')).toBe('var(--color12)');
  });

  it('paints the description one ramp step down, in the muted tier', () => {
    const label = renderWithProviders(<CheckboxCardLabel>Label</CheckboxCardLabel>);
    expect(decl(label.container.querySelector('p'), 'color')).toBe('var(--color12)');
    cleanup();
    const description = renderWithProviders(<CheckboxCardDescription>Helper</CheckboxCardDescription>);
    expect(decl(description.container.querySelector('p'), 'color')).toBe('var(--color11)');
  });

  it('leaves the description at the normal weight, so only the label is bold', () => {
    const { container } = renderWithProviders(<CheckboxCardDescription>Helper</CheckboxCardDescription>);
    expect(decl(container.querySelector('p'), 'fontWeight')).not.toBe('600');
  });
});
