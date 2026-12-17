import type { Board } from '@repo/store';

export type BoardFilter = 'all' | 'my' | 'team';

export const BOARD_FILTERS: BoardFilter[] = ['all', 'my', 'team'];

export type BoardsViewState = 'loading' | 'idle' | 'empty' | 'list';

interface BoardLists {
  myBoards?: Board[];
  teamBoards?: Board[];
}

const matchingBoards = (boards: Board[] | undefined, search: string, shown: boolean): Board[] => {
  const needle = search.toLowerCase();
  return shown ? (boards ?? []).filter((board) => board.title.toLowerCase().includes(needle)) : [];
};

/** The boards each section shows: the active filter hides a section, the search narrows both. */
export const visibleBoards = (data: BoardLists | undefined, search: string, filter: BoardFilter) => ({
  myBoards: matchingBoards(data?.myBoards, search, filter !== 'team'),
  teamBoards: matchingBoards(data?.teamBoards, search, filter !== 'my'),
});

interface ViewStateInput {
  isLoading: boolean;
  isRefetching: boolean;
  visibleCount: number;
}

/** Which body the boards screen renders; `idle` is a refetch of an empty first load, which shows nothing. */
export const boardsViewState = ({ isLoading, isRefetching, visibleCount }: ViewStateInput): BoardsViewState => {
  if (isLoading) {
    return isRefetching ? 'idle' : 'loading';
  }
  return visibleCount === 0 ? 'empty' : 'list';
};
