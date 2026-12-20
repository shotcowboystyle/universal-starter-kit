import { renderWithProviders } from '@repo/test-utils';
import { Preset } from '@repo/theme';
import type { Knobs } from '@repo/theme';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RichEditorContext } from '../context';

vi.mock<object>(import('@repo/forms'), async (importOriginal) => ({
  ...(await importOriginal()),
  Button: (props: any) => (
    <button
      type="button"
      aria-label={props['aria-label']}
      onClick={props.onPress}>
      {props.children}
    </button>
  ),
}));

vi.mock<object>(import('@repo/ui'), () => ({
  Tooltip: ({ children }: any) => children,
  useDirection: () => 'ltr',
}));

const { ToolbarButton, ToolbarDropdownButton } = await import('./ToolbarButton');

const chromeRadius = (overrides: Partial<Knobs>, dropdown = false) => {
  const { getByRole } = renderWithProviders(
    <Preset overrides={overrides}>
      <RichEditorContext.Provider
        size
        compact={false}
        disabled={false}>
        {dropdown ? (
          <ToolbarDropdownButton
            aria-label="Heading"
            onPress={() => {}}>
            H
          </ToolbarDropdownButton>
        ) : (
          <ToolbarButton
            aria-label="Bold"
            onPress={() => {}}>
            B
          </ToolbarButton>
        )}
      </RichEditorContext.Provider>
    </Preset>,
  );
  const chrome = getByRole('button').firstElementChild;
  // v3 hashes its atomic class names, so read the radius the injected rules
  // declare for the chrome (custom-property values stay unresolved in happy-dom).
  const radius = [...document.styleSheets]
    .flatMap((sheet) => [...sheet.cssRules])
    .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && chrome?.matches(rule.selectorText) === true)
    .map(
      (rule) => rule.style.getPropertyValue('border-top-left-radius') || rule.style.getPropertyValue('border-radius'),
    )
    .findLast((value) => value !== '');
  cleanup();
  return radius;
};

describe('toolbar chrome rides the borderRadius knob (DG-RAD-01, MPO-56)', () => {
  afterEach(cleanup);

  it('squares the visible chrome at none', () => {
    expect(chromeRadius({ borderRadius: 'none' })).toBe('var(--c-radius-0)');
    expect(chromeRadius({ borderRadius: 'none' }, true)).toBe('var(--c-radius-0)');
  });

  it('follows the token scale above none', () => {
    expect(chromeRadius({ borderRadius: 'medium' })).toBe('var(--c-radius-4)');
    expect(chromeRadius({ borderRadius: 'large' }, true)).toBe('var(--c-radius-6)');
  });
});
