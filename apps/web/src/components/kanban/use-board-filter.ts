import { useMemo, useState } from 'react';

import type { Board } from '@/types/db-interface';

type FilterType = 'all' | 'my' | 'team';

const isFilterType = (value: unknown): value is FilterType => value === 'all' || value === 'my' || value === 'team';

const matchesSearch = (search: string) => (board: Board) => board.title.toLowerCase().includes(search.toLowerCase());

/** The search box and my/team filter: which sections to show and the boards that match the search. */
export const useBoardFilter = (myBoards: Board[] | undefined, teamBoards: Board[] | undefined) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');

  const filteredMyBoards = useMemo(() => myBoards?.filter(matchesSearch(search)), [myBoards, search]);
  const filteredTeamBoards = useMemo(() => teamBoards?.filter(matchesSearch(search)), [teamBoards, search]);
  const onFilterChange = (value: unknown) => {
    if (isFilterType(value)) {
      setFilter(value);
    }
  };

  return {
    search,
    setSearch,
    filter,
    onFilterChange,
    filteredMyBoards,
    filteredTeamBoards,
    shouldShowMyBoards: filter === 'all' || filter === 'my',
    shouldShowTeamBoards: filter === 'all' || filter === 'team',
  };
};
