/**
 * The story-backed Chip (`Components/Chip`) spreads the resolver's
 * borderWidth as-is. The knob spec used to describe the frame as an ignore pinned
 * at 1, and the sweep measured 1 / 1 / 1 / 2 while a local `Math.max(…, 1)`
 * floor was in place; that floor has since been removed, so the real ladder is
 * the resolver's, and the box moves with it. This pins the declared edge at
 * every stop so the doc row cannot drift from the component again.
 *
 * Assertions read the border-width the FRAME's own classes paint.
 */

import { paintedDecl } from '@repo/forms/src/shared/painted-css.test-helper.ts';
import { renderWithProviders } from '@repo/test-utils';
import { Preset } from '@repo/theme';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Chip } from './index';

const STOPS = ['none', 'small', 'medium', 'large'] as const;

const renderAt = (stop: (typeof STOPS)[number], outlined = false): string[] => {
  const result = renderWithProviders(
    <Preset overrides={{ fillStyle: outlined ? 'outlined' : 'filled', borderWidth: stop }}>
      <Chip
        variant="outlined"
        onPress={() => {}}>
        Fire
      </Chip>
    </Preset>,
  );
  const frame = result.container.querySelector<HTMLElement>('[data-chip]')!;
  const atoms = [paintedDecl(frame, ['border-width', 'border-top-width'])].filter((v): v is string => v !== undefined);
  cleanup();
  return atoms;
};

describe('Chip borderWidth ladder', () => {
  afterEach(cleanup);

  it("the frame honors the resolver's edge: 0 / 0.5 / 1 / 2", () => {
    expect(renderAt('none')).toStrictEqual(['0px']);
    expect(renderAt('small')).toStrictEqual(['0.5px']);
    expect(renderAt('medium')).toStrictEqual(['1px']);
    expect(renderAt('large')).toStrictEqual(['2px']);
  });

  it('medium and large differ, so the chip box moves with the stop', () => {
    expect(renderAt('medium')).not.toStrictEqual(renderAt('large'));
  });

  it("none under fillStyle:outlined is the resolver's hairline, not a local floor", () => {
    expect(renderAt('none', true)).toStrictEqual(['0.5px']);
  });
});
