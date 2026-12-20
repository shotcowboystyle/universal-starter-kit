import { paintedDecl } from '@repo/forms/src/shared/painted-css.test-helper.ts';
import { renderWithProviders } from '@repo/test-utils';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RichEditorContext } from '../context';

vi.mock<object>(import('@repo/forms'), async (importOriginal) => ({
  ...(await importOriginal()),
  Button: (props: { 'aria-label': string; children: unknown; onPress?: () => void }) => (
    <button
      type="button"
      aria-label={props['aria-label']}
      onClick={props.onPress}>
      {props.children as never}
    </button>
  ),
}));

vi.mock<object>(import('@repo/ui'), () => ({
  Tooltip: ({ children }: { children: unknown }) => children,
  useDirection: () => 'ltr',
}));

const { ToolbarButton } = await import('./ToolbarButton');

// v3 drops `hoverStyle` objects and a variant fill replaces the whole prop, so
// pin the chrome's rest AND hover paint for each active/unavailable pairing.
const chromeFill = (active: boolean, disabled: boolean) => {
  const { getByRole } = renderWithProviders(
    <RichEditorContext.Provider
      size
      compact={false}
      disabled={disabled}>
      <ToolbarButton
        aria-label="Bold"
        active={active}
        onPress={() => {}}>
        B
      </ToolbarButton>
    </RichEditorContext.Provider>,
  );
  const chrome = getByRole('button').firstElementChild;
  if (!chrome) {
    throw new Error('chrome not rendered');
  }
  return [paintedDecl(chrome, 'background-color'), paintedDecl(chrome, 'background-color', 'hover')];
};

describe('ToolbarButton chrome fill', () => {
  afterEach(cleanup);

  it('lights up on hover when idle', () => {
    expect(chromeFill(false, false)).toStrictEqual([undefined, 'var(--color4)']);
  });

  it('keeps the active fill at rest and the hover fill on hover', () => {
    expect(chromeFill(true, false)).toStrictEqual(['var(--color5)', 'var(--color4)']);
  });

  it('keeps the active fill but never lights up while unavailable', () => {
    expect(chromeFill(true, true)).toStrictEqual(['var(--color5)', 'transparent']);
  });
});
