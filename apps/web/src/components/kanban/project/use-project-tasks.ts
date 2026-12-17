import { useCallback, useEffect, useMemo, useState } from 'react';

import { useWorkspaceStore } from '@/stores/workspace-store';
import type { Task } from '@/types/db-interface';

/**
 * A project's tasks: seeded from (and re-synced to) `initialTasks`, loaded from
 * the workspace store when the project changes, narrowed by the status filter.
 */
export const useProjectTasks = (projectId: string, initialTasks: Task[]) => {
  const { filter, fetchTasksByProject } = useWorkspaceStore();
  const [tasks, setTasks] = useState(initialTasks);

  // Update local state when initialTasks changes
  const [prevInitialTasks, setPrevInitialTasks] = useState(initialTasks);
  if (prevInitialTasks !== initialTasks) {
    setPrevInitialTasks(initialTasks);
    setTasks(initialTasks);
  }

  // Handle task updates from child components
  const handleTaskUpdate = useCallback(async () => {
    try {
      const fetchedTasks = await fetchTasksByProject(projectId);
      setTasks(fetchedTasks);
    } catch (error) {
      console.error('Error updating tasks:', error);
    }
  }, [projectId, fetchTasksByProject]);

  // Fetch tasks when the project changes
  useEffect(() => {
    const loadTasks = async () => {
      if (projectId == null || projectId === '') {
        return;
      }

      try {
        const fetchedTasks = await fetchTasksByProject(projectId);
        setTasks(fetchedTasks);
      } catch (error) {
        console.error('Failed to load tasks:', error);
      }
    };

    void loadTasks();
  }, [projectId, fetchTasksByProject]);

  const filteredTasks = useMemo(() => {
    if (filter.status == null || filter.status === '' || !tasks?.length) {
      return tasks ?? [];
    }
    return tasks.filter((task) => task.status === filter.status);
  }, [tasks, filter.status]);

  const tasksIds = useMemo(() => tasks?.map((task) => task._id) ?? [], [tasks]);

  return { filteredTasks, tasksIds, handleTaskUpdate };
};
