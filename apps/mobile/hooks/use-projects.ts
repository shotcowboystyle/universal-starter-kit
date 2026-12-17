import { createProjectMutationHooks, invalidateBoardProjects, PROJECT_KEYS } from '@repo/store';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { projectApi } from '@/lib/api/project-api';

export const useProjects = (boardId?: string) =>
  useQuery({
    queryKey: PROJECT_KEYS.list(boardId ?? ''),
    queryFn: async () => {
      if (boardId === undefined || boardId === '') {
        throw new Error('Board ID is required');
      }
      return await projectApi.getProjects(boardId);
    },
    enabled: boardId !== undefined && boardId !== '',
  });

export const { useCreateProject, useUpdateProject } = createProjectMutationHooks(projectApi);

export const useDeleteProject = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, boardId }: { id: string; boardId?: string }) => {
      await projectApi.deleteProject(id);
      return { boardId };
    },
    onSuccess: ({ boardId }, { id }) => {
      invalidateBoardProjects(queryClient, boardId);
      queryClient.removeQueries({ queryKey: PROJECT_KEYS.detail(id) });
    },
  });
};
