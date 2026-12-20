import { paintedDecl } from '@repo/forms/src/shared/painted-css.test-helper.ts';
import { renderWithProviders } from '@repo/test-utils';
import { describe, expect, it, vi } from 'vitest';

import { Tabs } from './index';

vi.mock(import('@repo/theme'), async (importOriginal) => ({
  ...(await importOriginal()),
  useReadableTextOn: () => '#fff',
}));

describe('selected tab ink follows its painted surface', () => {
  it('uses page-surface ink for the band even when contained tint needs white ink', () => {
    const result = renderWithProviders(
      <Tabs
        variant="band"
        value="one"
        items={[{ value: 'one', label: 'Selected' }]}
      />,
    );
    expect(paintedDecl(result.getByText('Selected'), 'color')).toMatch(/^var\(--color/u);
  });

  it('keeps contrasting tint ink for the contained indicator', () => {
    const result = renderWithProviders(
      <Tabs
        variant="contained"
        value="one"
        items={[{ value: 'one', label: 'Selected' }]}
      />,
    );
    expect(paintedDecl(result.getByText('Selected'), 'color') ?? '').not.toMatch(/^var\(--color/u);
  });
});
