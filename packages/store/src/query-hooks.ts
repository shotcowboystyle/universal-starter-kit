// React Query hooks shared by the web and mobile apps. Each app passes its own API client,
// so platform-specific concerns (auth tokens, 401 handling) stay in the app.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  BOARD_KEYS,
  BOARD_LIST_QUERY_OPTIONS,
  PROJECT_KEYS,
  TASK_KEYS,
  TASK_LIST_QUERY_OPTIONS,
  invalidateBoardAndList,
  invalidateBoardProjects,
} from './query-cache';
import type { Board, Project } from './types';

const splitId = <TUpdate>({ id, ...updates }: { id: string } & TUpdate): [string, TUpdate] => [
  id,
  // SAFETY: the rest of `{ id } & TUpdate` is TUpdate minus its id, which the API ignores
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- generic rest cannot be narrowed back to TUpdate
  updates as TUpdate,
];

interface BoardApi<TBoards, TCreate, TUpdate> {
  getBoards: () => Promise<TBoards>;
  getBoardById: (id: string) => Promise<Board>;
  createBoard: (input: TCreate) => Promise<Board>;
  updateBoard: (id: string, input: TUpdate) => Promise<Board>;
  deleteBoard: (id: string) => Promise<void>;
}

export const createBoardHooks = <TBoards, TCreate, TUpdate>(api: BoardApi<TBoards, TCreate, TUpdate>) => {
  const useBoards = () =>
    useQuery({
      queryKey: BOARD_KEYS.list(),
      queryFn: async () => await api.getBoards(),
      ...BOARD_LIST_QUERY_OPTIONS,
    });

  const useBoard = (boardId?: string) =>
    useQuery({
      queryKey: BOARD_KEYS.detail(boardId ?? ''),
      queryFn: async () => await api.getBoardById(boardId ?? ''),
      enabled: boardId !== undefined && boardId !== '',
    });

  const useCreateBoard = () => {
    const queryClient = useQueryClient();
    return useMutation({
      mutationFn: async (input: TCreate) => await api.createBoard(input),
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: BOARD_KEYS.list() });
      },
    });
  };

  const useUpdateBoard = () => {
    const queryClient = useQueryClient();
    return useMutation({
      mutationFn: async (variables: { id: string } & TUpdate) => await api.updateBoard(...splitId(variables)),
      onSuccess: (updatedBoard) => {
        invalidateBoardAndList(queryClient, updatedBoard._id);
      },
    });
  };

  const useDeleteBoard = () => {
    const queryClient = useQueryClient();
    return useMutation({
      mutationFn: async (id: string) => {
        await api.deleteBoard(id);
      },
      onSuccess: (_, boardId) => {
        void queryClient.invalidateQueries({ queryKey: BOARD_KEYS.list() });
        queryClient.removeQueries({ queryKey: BOARD_KEYS.detail(boardId) });
      },
    });
  };

  return { useBoards, useBoard, useCreateBoard, useUpdateBoard, useDeleteBoard };
};

interface ProjectApi<TCreate, TUpdate> {
  createProject: (input: TCreate) => Promise<Project>;
  updateProject: (id: string, input: TUpdate) => Promise<Project>;
}

/** Create and update mutations; both refresh the board's project list. */
export const createProjectMutationHooks = <TCreate, TUpdate>(api: ProjectApi<TCreate, TUpdate>) => {
  const useCreateProject = () => {
    const queryClient = useQueryClient();
    return useMutation({
      mutationFn: async (input: TCreate) => await api.createProject(input),
      onSuccess: (newProject) => {
        invalidateBoardProjects(queryClient, newProject.board);
      },
    });
  };

  const useUpdateProject = () => {
    const queryClient = useQueryClient();
    return useMutation({
      mutationFn: async (variables: { id: string } & TUpdate) => await api.updateProject(...splitId(variables)),
      onSuccess: (updatedProject) => {
        invalidateBoardProjects(queryClient, updatedProject.board);
        void queryClient.invalidateQueries({ queryKey: PROJECT_KEYS.detail(updatedProject._id) });
      },
    });
  };

  return { useCreateProject, useUpdateProject };
};

/** Task list for an optional project and/or assignee; disabled until one of them is set. */
export const useTaskList = <TTask>(
  getTasks: (projectId?: string, assigneeId?: string) => Promise<TTask[]>,
  projectId?: string,
  assigneeId?: string,
) =>
  useQuery({
    queryKey: TASK_KEYS.list({ project: projectId, assignee: assigneeId }),
    queryFn: async () => await getTasks(projectId, assigneeId),
    enabled: (projectId !== undefined && projectId !== '') || (assigneeId !== undefined && assigneeId !== ''),
    ...TASK_LIST_QUERY_OPTIONS,
  });
