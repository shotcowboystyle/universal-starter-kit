// Board-related types and constants that are used across the application

export interface CreateBoardInput {
  title: string;
  description?: string;
  // MongoDB ObjectId of the board owner
  owner: string;
}

export interface UpdateBoardInput {
  title?: string;
  description?: string | null;
}

export { BOARD_KEYS } from '@repo/store';
