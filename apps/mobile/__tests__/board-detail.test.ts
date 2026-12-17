import type { Project } from '@repo/store';
import { describe, expect, it } from 'vitest';

import { boardHeaderTitle, combineQueryFlags, sortProjectsByOrder } from '@/lib/board-detail';

describe(combineQueryFlags, () => {
  it('is busy when any query is', () => {
    expect(
      combineQueryFlags({ isLoading: false, isRefetching: true }, { isLoading: true, isRefetching: false }),
    ).toStrictEqual({ isLoading: true, isRefetching: true });
  });

  it('is idle when every query is', () => {
    expect(
      combineQueryFlags({ isLoading: false, isRefetching: false }, { isLoading: false, isRefetching: false }),
    ).toStrictEqual({ isLoading: false, isRefetching: false });
  });
});

describe(boardHeaderTitle, () => {
  it('uses the board title when there is one', () => {
    expect(boardHeaderTitle({ title: 'Roadmap' }, 'Boards')).toBe('Roadmap');
  });

  it.each([undefined, { title: '' }])('falls back for %j', (board) => {
    expect(boardHeaderTitle(board, 'Boards')).toBe('Boards');
  });
});

describe(sortProjectsByOrder, () => {
  // SAFETY: only `_id` and `orderInBoard` are read by the helper.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial fixture
  const project = (_id: string, orderInBoard?: number) => ({ _id, orderInBoard }) as Project;

  it('sorts ascending by orderInBoard, treating a missing order as 0, without mutating the input', () => {
    const input = [project('c', 2), project('a'), project('b', 1)];

    expect(sortProjectsByOrder(input).map((p) => p._id)).toStrictEqual(['a', 'b', 'c']);
    expect(input.map((p) => p._id)).toStrictEqual(['c', 'a', 'b']);
  });
});
