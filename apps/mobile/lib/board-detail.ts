import type { Project } from '@repo/store';

interface QueryFlags {
  isLoading: boolean;
  isRefetching: boolean;
}

/** One loading/refetching pair for several queries: busy as soon as any of them is. */
export const combineQueryFlags = (...queries: QueryFlags[]): QueryFlags => ({
  isLoading: queries.some((query) => query.isLoading),
  isRefetching: queries.some((query) => query.isRefetching),
});

/** The board title for the header; the fallback while the board is loading or untitled. */
export const boardHeaderTitle = (board: { title: string } | undefined, fallback: string) =>
  board?.title === undefined || board.title === '' ? fallback : board.title;

export const sortProjectsByOrder = (projects: Project[]) =>
  projects.toSorted((a, b) => (a.orderInBoard ?? 0) - (b.orderInBoard ?? 0));
