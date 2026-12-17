import type { Table } from '@tanstack/react-table';
import { describe, expect, it } from 'vitest';

import { reorderColumns, stickyInsets } from './use-root-state';

describe(reorderColumns, () => {
  const leafIds = ['a', 'b', 'c', 'd'];

  it('moves the dragged column into the target slot', () => {
    expect(reorderColumns('a', 'c', [], leafIds)).toStrictEqual(['b', 'c', 'a', 'd']);
    expect(reorderColumns('d', 'b', [], leafIds)).toStrictEqual(['a', 'd', 'b', 'c']);
  });

  it('prefers the table column order over the leaf order', () => {
    expect(reorderColumns('a', 'b', ['b', 'a', 'c'], leafIds)).toStrictEqual(['a', 'b', 'c']);
  });

  it('changes nothing without a payload, onto itself, or for an unknown column', () => {
    expect(reorderColumns(undefined, 'a', [], leafIds)).toBeNull();
    expect(reorderColumns('', 'a', [], leafIds)).toBeNull();
    expect(reorderColumns('a', 'a', [], leafIds)).toBeNull();
    expect(reorderColumns('x', 'a', [], leafIds)).toBeNull();
    expect(reorderColumns('a', 'x', [], leafIds)).toBeNull();
  });
});

describe(stickyInsets, () => {
  const sizes = new Map([
    ['a', 100],
    ['b', 150],
    ['c', 200],
    ['d', 50],
  ]);
  const tableWith = (pinning?: { left?: string[]; right?: string[] }) =>
    // SAFETY: the test double implements only the two Table members stickyInsets reads
    ({
      getState: () => ({ columnPinning: pinning }),
      getColumn: (id: string) => {
        const size = sizes.get(id);
        return size === undefined ? undefined : { getSize: () => size };
      },
    }) as unknown as Table<unknown>;
  const chrome = { leading: 40, trailing: 30 };

  it('offsets a left-pinned column by the pinned columns before it plus the leading chrome', () => {
    const table = tableWith({ left: ['a', 'b'], right: ['d'] });
    expect(stickyInsets(table, 'a', chrome)).toStrictEqual({ insetInlineStart: 40 });
    expect(stickyInsets(table, 'b', chrome)).toStrictEqual({ insetInlineStart: 140 });
  });

  it('offsets a right-pinned column by the pinned columns after it plus the trailing chrome', () => {
    const table = tableWith({ left: [], right: ['c', 'd'] });
    expect(stickyInsets(table, 'd', chrome)).toStrictEqual({ insetInlineEnd: 30 });
    expect(stickyInsets(table, 'c', chrome)).toStrictEqual({ insetInlineEnd: 80 });
  });

  it('is null for an unpinned column or a table with no pinning state', () => {
    expect(stickyInsets(tableWith({ left: ['a'] }), 'c', chrome)).toBeNull();
    expect(stickyInsets(tableWith(), 'a', chrome)).toBeNull();
  });
});
