import { createProjectMutationHooks, invalidateBoardProjects } from '@repo/store';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { PROJECT_KEYS } from '@/types/project-api';
import type { CreateProjectInput, UpdateProjectInput } from '@/types/project-api';

import { projectApi } from '../project-api';

type EntityRef = string | { _id: string };

const getRefId = (ref: EntityRef | null | undefined): string | undefined =>
  ref instanceof Object ? ref._id : (ref ?? undefined);

const hasId = (id: string | undefined): id is string => id !== undefined && id !== '';

export const useProjects = (boardId?: string | { _id: string; title: string }) => {
  const resolvedId = getRefId(boardId);
  const id = hasId(resolvedId) ? resolvedId : undefined;

  return useQuery({
    queryKey: PROJECT_KEYS.list(id ?? ''),
    queryFn: async () => {
      if (!hasId(id)) {
        throw new Error('Board ID is required');
      }
      return await projectApi.getProjects(id);
    },
    enabled: hasId(id),
  });
};

export const useProject = (id: string | { _id: string } | undefined) => {
  const resolvedId = getRefId(id);
  const projectId = hasId(resolvedId) ? resolvedId : undefined;

  return useQuery({
    queryKey: PROJECT_KEYS.detail(projectId ?? ''),
    queryFn: async () => {
      if (!hasId(projectId)) {
        throw new Error('Project ID is required');
      }
      return await projectApi.getProjectById(projectId);
    },
    enabled: hasId(projectId),
  });
};

export const { useCreateProject, useUpdateProject } = createProjectMutationHooks({
  createProject: async (input: CreateProjectInput) => await projectApi.createProject(input),
  // Only title and description are sent; a missing description is sent as null
  updateProject: async (id: string, updates: Omit<UpdateProjectInput, 'owner'>) =>
    await projectApi.updateProject(id, { title: updates.title, description: updates.description ?? null }),
});

export const useDeleteProject = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (projectId: string) => {
      await projectApi.deleteProject(projectId);
    },
    onSuccess: (_, projectId, context: { boardId?: string } | undefined) => {
      // Invalidate the projects list for the board if we have the boardId
      invalidateBoardProjects(queryClient, context?.boardId);
      // Remove the specific project from the cache
      queryClient.removeQueries({
        queryKey: PROJECT_KEYS.detail(projectId),
      });
    },
  });
};
