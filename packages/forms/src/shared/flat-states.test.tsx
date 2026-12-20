import { renderWithProviders } from '@repo/test-utils';
import { View, styled } from 'tamagui';
import { describe, expect, it, vi } from 'vitest';

import { flattenStateStyles, foldStateLayers } from './flat-states';
import { paintedDecl } from './painted-css.test-helper';

// v3 silently drops `hoverStyle`-style objects, so these pin that the folded
// object form actually reaches the stylesheet under the state pseudo.
const Probe = styled(View, {
  name: 'FlatStatesProbe',
  backgroundColor: 'red',
  variants: {
    folded: {
      true: flattenStateStyles({ hoverStyle: { backgroundColor: 'blue' } }),
    },
  } as const,
});

const probe = (container: HTMLElement) => {
  const el = container.querySelector('[data-testid="probe"]');
  if (!el) {
    throw new Error('probe not rendered');
  }
  return el;
};

describe(flattenStateStyles, () => {
  it('paints a folded state passed as props, keeping the base', () => {
    const { container } = renderWithProviders(
      <View
        data-testid="probe"
        {...flattenStateStyles({
          backgroundColor: 'red',
          hoverStyle: { backgroundColor: 'blue' },
          pressStyle: { backgroundColor: 'green' },
          focusVisibleStyle: { outlineWidth: 2 },
        })}
      />,
    );
    const el = probe(container);
    expect(paintedDecl(el, 'background-color')).toBe('red');
    expect(paintedDecl(el, 'background-color', 'hover')).toBe('blue');
    expect(paintedDecl(el, 'background-color', 'active')).toBe('green');
    expect(paintedDecl(el, 'outline-width', 'focus-visible')).toBe('2px');
  });

  it('paints a folded state from a styled() variant over the styled base', () => {
    const { container } = renderWithProviders(
      <Probe
        data-testid="probe"
        folded
      />,
    );
    const el = probe(container);
    expect(paintedDecl(el, 'background-color')).toBe('red');
    expect(paintedDecl(el, 'background-color', 'hover')).toBe('blue');
  });

  it('a flat variant fill drops the base hover clause, so variants must restate it', () => {
    const Row = styled(View, {
      name: 'FlatStatesRowProbe',
      ...flattenStateStyles({ backgroundColor: 'red', hoverStyle: { backgroundColor: 'blue' } }),
      variants: { selected: { false: { backgroundColor: 'transparent' } } } as const,
    });
    const { container } = renderWithProviders(
      <Row
        data-testid="probe"
        selected={false}
      />,
    );
    const el = probe(container);
    expect(paintedDecl(el, 'background-color')).toBe('transparent');
    expect(paintedDecl(el, 'background-color', 'hover')).toBeUndefined();
  });

  it('merges a state into an existing clause string', () => {
    expect(
      flattenStateStyles({ opacity: '0.7 hover:1', focusVisibleStyle: { opacity: 1 }, enterStyle: { opacity: 0 } }),
    ).toStrictEqual({ opacity: { default: '0.7', hover: '1', 'focus-visible': 1, enter: 0 } });
  });
});

describe(foldStateLayers, () => {
  const defaults = { backgroundColor: 'color4', hoverStyle: { backgroundColor: 'color5' } };

  it('lets a later clause beat an earlier hoverStyle object', () => {
    expect(foldStateLayers(defaults, { backgroundColor: 'hover:transparent press:transparent' })).toStrictEqual({
      backgroundColor: { default: 'color4', hover: 'transparent', press: 'transparent' },
    });
  });

  it('lets a later plain value replace only the base, keeping earlier states', () => {
    expect(foldStateLayers(defaults, { backgroundColor: 'red' })).toStrictEqual({
      backgroundColor: { default: 'red', hover: 'color5' },
    });
  });

  it('passes non-style values through and lets them replace', () => {
    const onPress = vi.fn<() => void>();
    // oxlint-disable-next-line sonarjs/no-undefined-assignment -- an explicit undefined prop is the case under test
    expect(foldStateLayers({ onPress: undefined, padding: '2' }, { onPress })).toStrictEqual({ onPress, padding: '2' });
  });
});
