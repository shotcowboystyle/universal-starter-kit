import type { Board } from '@/types/db-interface';

/** The owner's display name: an owner id is shown as is, a populated owner by its name. */
export const ownerName = (owner: Board['owner']): string =>
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Board.owner is an API union of owner id or populated user
  typeof owner === 'string' ? owner : owner?.name || 'Unknown';

/** The board's project titles joined for display; '0' when it has none. */
export const projectTitles = (projects: Board['projects']): string =>
  projects.length > 0 ? projects.map((project) => project.title).join(' / ') : '0';

export const isBlank = (value: string | undefined): boolean => value === undefined || value === '';
