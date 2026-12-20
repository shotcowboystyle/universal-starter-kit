import { renderWithProviders } from '@repo/test-utils';
import { Preset } from '@repo/theme';
import type { BorderRadius } from '@repo/theme';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { paintedDecl } from '../shared/painted-css.test-helper';

import { Skeleton } from './index';

const textBoneRadius = (borderRadius: BorderRadius) => {
  const { container } = renderWithProviders(
    <Preset overrides={{ borderRadius }}>
      <Skeleton
        variant="text"
        width={120}
      />
    </Preset>,
  );
  // v3 marks the frame with its name and hashes the atomic radius class, so read the painted rule.
  const bone = container.querySelector('[name="Skeleton"]')!;
  const radius = paintedDecl(bone, ['border-radius', 'border-top-left-radius']);
  cleanup();
  return radius;
};

describe('Skeleton text bones ride DEFAULT', () => {
  afterEach(cleanup);

  it('takes the token at every stop, square at none', () => {
    expect(textBoneRadius('none')).toBe('var(--c-radius-0)');
    expect(textBoneRadius('small')).toBe('var(--c-radius-2)');
    expect(textBoneRadius('large')).toBe('var(--c-radius-6)');
    expect(textBoneRadius('full')).toBe('var(--c-radius-12)');
  });
});
