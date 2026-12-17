import { createBoardHooks } from '@repo/store';

import { boardApi } from '@/lib/api/board-api';

export const { useBoards, useBoard, useCreateBoard, useUpdateBoard, useDeleteBoard } = createBoardHooks(boardApi);
