import type { Task, TaskStatus } from '@repo/store';

/** The tasks with the given status; all of them when no status filter is active. */
export const filterTasksByStatus = (tasks: Task[], status?: TaskStatus | null) =>
  status == null ? tasks : tasks.filter((task) => task.status === status);

/** `visible/total` while a filter narrows the list, else just the count. */
export const taskCountLabel = (visible: number, total: number, isFiltered: boolean) =>
  isFiltered ? `${visible}/${total}` : visible;
