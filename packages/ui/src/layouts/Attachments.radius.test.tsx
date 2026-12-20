// @vitest-environment jsdom

import { paintedDecl } from '@repo/forms/src/shared/painted-css.test-helper.ts';
import { renderWithProviders } from '@repo/test-utils';
import { Preset } from '@repo/theme';
import type { Knobs } from '@repo/theme';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Attachments } from './Attachments';
import type { AttachmentItem } from './Attachments';

const items: AttachmentItem[] = [
  { id: 'a', fileName: 'restore-log.txt', fileUrl: '/a.txt', fileSize: 12_000 },
  { id: 'b', fileName: 'topology.txt', fileUrl: '/b.txt', fileSize: 812_000 },
];

const CORNERS = ['start-start', 'start-end', 'end-start', 'end-end'] as const;

/** The logical corner radii each row's own atomic rules paint. */
const rowRadii = (overrides: Partial<Knobs>) => {
  renderWithProviders(
    <Preset overrides={overrides}>
      <Attachments items={items} />
    </Preset>,
  );
  return screen
    .getAllByRole('listitem')
    .map((row) => Object.fromEntries(CORNERS.map((corner) => [corner, paintedDecl(row, `border-${corner}-radius`)])));
};

describe('Attachments rows are a CONTAINER-CAP stack', () => {
  afterEach(cleanup);

  it('caps the outer corners at the row padding at full', () => {
    const [first, last] = rowRadii({ borderRadius: 'full', space: 'medium' });
    expect(first).toMatchObject({ 'start-start': '18px', 'start-end': '18px' });
    expect(last).toMatchObject({ 'end-start': '18px', 'end-end': '18px' });
  });

  it('caps large at 13 under space small, where 16 would exceed the padding', () => {
    const [first] = rowRadii({ borderRadius: 'large', space: 'small' });
    expect(first).toMatchObject({ 'start-start': '13px', 'start-end': '13px' });
  });

  it('declares each row a StackedRow cap with the stops it resolved', () => {
    renderWithProviders(
      <Preset overrides={{ borderRadius: 'large', space: 'small' }}>
        <Attachments items={items} />
      </Preset>,
    );
    const declared = screen.getAllByRole('listitem').map((row) => ({
      container: row.dataset.constraintContainer,
      position: row.dataset.stackPosition,
      radius: row.dataset.radiusKnob,
      space: row.dataset.spaceKnob,
    }));
    expect(declared).toStrictEqual([
      { container: 'StackedRow', position: 'first', radius: 'large', space: 'small' },
      { container: 'StackedRow', position: 'last', radius: 'large', space: 'small' },
    ]);
  });

  it('squares every corner at none', () => {
    for (const row of rowRadii({ borderRadius: 'none' })) {
      expect(Object.values(row).filter((r) => r !== '0px' && r !== 'var(--c-radius-0)')).toStrictEqual([]);
      expect(Object.values(row)).toHaveLength(4);
    }
  });
});
