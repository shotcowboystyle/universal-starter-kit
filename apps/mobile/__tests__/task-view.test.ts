import { TaskStatus } from '@repo/store';
import type { Task } from '@repo/store';
import { describe, expect, it } from 'vitest';

import { filterTasksByStatus, taskCountLabel } from '@/lib/task-view';

// SAFETY: only `status` is read by the helpers.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial fixture
const task = (status: TaskStatus) => ({ status }) as Task;

describe(filterTasksByStatus, () => {
  const tasks = [task(TaskStatus.TODO), task(TaskStatus.DONE), task(TaskStatus.TODO)];

  it('keeps every task without a status filter', () => {
    expect(filterTasksByStatus(tasks)).toBe(tasks);
    expect(filterTasksByStatus(tasks, null)).toBe(tasks);
  });

  it('keeps only the tasks of the status', () => {
    expect(filterTasksByStatus(tasks, TaskStatus.TODO)).toHaveLength(2);
    expect(filterTasksByStatus(tasks, TaskStatus.IN_PROGRESS)).toStrictEqual([]);
  });
});

describe(taskCountLabel, () => {
  it('shows visible/total while filtered and the plain count otherwise', () => {
    expect(taskCountLabel(2, 5, true)).toBe('2/5');
    expect(taskCountLabel(5, 5, false)).toBe(5);
  });
});
