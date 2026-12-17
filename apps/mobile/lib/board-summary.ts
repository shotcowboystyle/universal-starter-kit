import type { Board } from '@repo/store';

/** The text a board card shows about the board, with the API's missing/empty fields normalized away. */
export const boardSummary = (board: Board) => ({
  projects: board.projects?.length > 0 ? board.projects.map((project) => project.title).join(' / ') : '0',
  members: board.members?.length > 0 ? board.members.map((member) => member.name).join(', ') : '',
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Board.owner is a string id or populated UserInfo
  owner: typeof board.owner === 'string' ? board.owner : board.owner?.name || 'Unknown',
  description: board.description === undefined || board.description === '' ? undefined : board.description,
});
