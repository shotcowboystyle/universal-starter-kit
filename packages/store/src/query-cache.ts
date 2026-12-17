// React Query keys, options and cache invalidation shared by the web and mobile apps.

import type { QueryClient } from '@tanstack/react-query';

export const BOARD_KEYS = {
  all: ['boards'] as const,
  lists: () => [...BOARD_KEYS.all, 'list'] as const,
  list: () => [...BOARD_KEYS.lists()] as const,
  details: () => [...BOARD_KEYS.all, 'detail'] as const,
  detail: (id: string) => [...BOARD_KEYS.details(), id] as const,
} as const;

export const TASK_KEYS = {
  all: ['tasks'] as const,
  lists: () => [...TASK_KEYS.all, 'list'] as const,
  list: (filters: { project?: string; assignee?: string } = {}) =>
    [
      ...TASK_KEYS.lists(),
      ...(filters.project !== undefined && filters.project !== '' ? [{ project: filters.project }] : []),
      ...(filters.assignee !== undefined && filters.assignee !== '' ? [{ assignee: filters.assignee }] : []),
    ] as const,
  details: () => [...TASK_KEYS.all, 'detail'] as const,
  detail: (id: string) => [...TASK_KEYS.details(), id] as const,
} as const;

export const PROJECT_KEYS = {
  all: ['projects'] as const,
  lists: () => [...PROJECT_KEYS.all, 'list'] as const,
  list: (boardId?: string) =>
    boardId !== undefined && boardId !== ''
      ? ([...PROJECT_KEYS.lists(), { boardId }] as const)
      : ([...PROJECT_KEYS.lists()] as const),
  details: () => [...PROJECT_KEYS.all, 'detail'] as const,
  detail: (id: string) => [...PROJECT_KEYS.details(), id] as const,
} as const;

const FIVE_MINUTES = 5 * 60 * 1000;
const THIRTY_SECONDS = 30_000;

export const BOARD_LIST_QUERY_OPTIONS = {
  retry: 3,
  retryDelay: (attemptIndex: number) => Math.min(1000 * 2 ** attemptIndex, THIRTY_SECONDS),
  staleTime: FIVE_MINUTES,
  gcTime: 2 * FIVE_MINUTES,
} as const;

export const TASK_LIST_QUERY_OPTIONS = {
  staleTime: 0,
  gcTime: FIVE_MINUTES,
} as const;

/** Refetch a board's list and its detail entry after the board changed. */
export const invalidateBoardAndList = (client: QueryClient, boardId: string) => {
  void client.invalidateQueries({ queryKey: BOARD_KEYS.list() });
  void client.invalidateQueries({ queryKey: BOARD_KEYS.detail(boardId) });
};

/** Refetch the project list of a board, given either its id or the populated board. */
export const invalidateBoardProjects = (client: QueryClient, board?: string | { _id: string }) => {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- API returns either a populated board or its id string
  const boardId = typeof board === 'string' ? board : board?._id;
  if (boardId !== undefined && boardId !== '') {
    void client.invalidateQueries({ queryKey: PROJECT_KEYS.list(boardId) });
  }
};
