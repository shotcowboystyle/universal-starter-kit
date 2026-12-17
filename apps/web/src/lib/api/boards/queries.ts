import { createBoardHooks, invalidateBoardAndList } from '@repo/store';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { boardApi } from '../board-api';

const boardHooks = createBoardHooks(boardApi);

export const { useBoard, useCreateBoard, useUpdateBoard, useDeleteBoard } = boardHooks;
export const useBoardsQuery = boardHooks.useBoards;

export const useAddBoardMember = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ boardId, memberId }: { boardId: string; memberId: string }) =>
      await boardApi.addBoardMember(boardId, memberId),
    onSuccess: (updatedBoard) => {
      invalidateBoardAndList(queryClient, updatedBoard._id);
    },
  });
};
