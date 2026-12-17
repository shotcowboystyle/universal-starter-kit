import { TASK_KEYS, useTaskList } from '@repo/store';
import type { UpdateTaskInput } from '@repo/store';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { taskApi } from '@/lib/api/task-api';
import { useAuthStore } from '@/stores/auth';

export const useTasks = (projectId?: string, assigneeId?: string) =>
  useTaskList(taskApi.getTasks, projectId, assigneeId);

export const useTask = (taskId?: string) =>
  useQuery({
    queryKey: TASK_KEYS.detail(taskId ?? ''),
    queryFn: async () => await taskApi.getTaskById(taskId ?? ''),
    enabled: taskId !== undefined && taskId !== '',
  });

export const useCreateTask = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: taskApi.createTask,
    onSuccess: (newTask) => {
      void queryClient.invalidateQueries({ queryKey: TASK_KEYS.list({ project: newTask.project }) });
      if (newTask.assignee != null) {
        // oxlint-disable-next-line anti-slop/no-runtime-typeof -- API returns either a populated user or its id string
        const assigneeId = typeof newTask.assignee === 'string' ? newTask.assignee : newTask.assignee._id;
        void queryClient.invalidateQueries({ queryKey: TASK_KEYS.list({ assignee: assigneeId }) });
      }
    },
  });
};

export const useUpdateTask = () => {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();

  return useMutation({
    mutationFn: async ({ id, ...updates }: { id: string } & Omit<UpdateTaskInput, 'lastModifier'>) => {
      if (user?._id === undefined || user._id === '') {
        throw new Error('User must be authenticated');
      }
      return await taskApi.updateTask(id, { ...updates, lastModifier: user._id });
    },
    onSuccess: (updatedTask) => {
      void queryClient.invalidateQueries({ queryKey: TASK_KEYS.detail(updatedTask._id) });
      void queryClient.invalidateQueries({ queryKey: TASK_KEYS.list({ project: updatedTask.project }) });
    },
  });
};

export const useDeleteTask = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: taskApi.deleteTask,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: TASK_KEYS.lists() });
    },
  });
};

export const useMoveTask = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      taskId,
      projectId,
      orderInProject,
    }: {
      taskId: string;
      projectId: string;
      orderInProject: number;
    }) => await taskApi.moveTask(taskId, projectId, orderInProject),
    onSuccess: (updatedTask) => {
      void queryClient.invalidateQueries({ queryKey: TASK_KEYS.lists() });
      void queryClient.invalidateQueries({ queryKey: TASK_KEYS.detail(updatedTask._id) });
    },
  });
};
