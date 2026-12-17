import type { Board } from '@repo/store';
import { describe, expect, it } from 'vitest';

import { boardsViewState, visibleBoards } from '@/lib/board-view';

// SAFETY: only `title` is read by the helpers.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial fixture
const board = (title: string) => ({ _id: title, title }) as Board;

const data = { myBoards: [board('Alpha'), board('Beta')], teamBoards: [board('Alpine'), board('Gamma')] };

describe(visibleBoards, () => {
  it('shows both sections for the all filter', () => {
    expect(visibleBoards(data, '', 'all')).toStrictEqual(data);
  });

  it('hides the section the filter excludes', () => {
    expect(visibleBoards(data, '', 'my')).toStrictEqual({ myBoards: data.myBoards, teamBoards: [] });
    expect(visibleBoards(data, '', 'team')).toStrictEqual({ myBoards: [], teamBoards: data.teamBoards });
  });

  it('narrows by a case-insensitive title search', () => {
    expect(visibleBoards(data, 'ALP', 'all')).toStrictEqual({
      myBoards: [data.myBoards[0]],
      teamBoards: [data.teamBoards[0]],
    });
  });

  it('is empty before the boards load', () => {
    expect(visibleBoards(undefined, '', 'all')).toStrictEqual({ myBoards: [], teamBoards: [] });
    expect(visibleBoards({}, '', 'all')).toStrictEqual({ myBoards: [], teamBoards: [] });
  });
});

describe(boardsViewState, () => {
  it.each([
    { isLoading: true, isRefetching: false, visibleCount: 0, state: 'loading' },
    { isLoading: true, isRefetching: true, visibleCount: 0, state: 'idle' },
    { isLoading: false, isRefetching: false, visibleCount: 0, state: 'empty' },
    { isLoading: false, isRefetching: true, visibleCount: 3, state: 'list' },
  ])('isLoading=$isLoading isRefetching=$isRefetching count=$visibleCount -> $state', ({ state, ...input }) => {
    expect(boardsViewState(input)).toBe(state);
  });
});
