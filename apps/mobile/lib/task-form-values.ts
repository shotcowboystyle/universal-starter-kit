import type { Task, User } from '@repo/store';
import { format } from 'date-fns';

/** The editable form fields of a fetched task. */
export const taskFormValues = (task: Task) => ({
  title: task.title,
  description: task.description ?? '',
  status: task.status,
  assigneeId: task.assignee?._id ?? null,
  dueDate: task.dueDate == null ? null : new Date(task.dueDate),
});

/** Name of the selected assignee, `Unassigned` when none is selected or the user has no name. */
export const assigneeDisplayName = (users: User[], assigneeId: string | null) => {
  const name = users.find((user) => user._id === assigneeId)?.name;
  return name === undefined || name === '' ? 'Unassigned' : name;
};

export const formatDueDate = (dueDate: Date | null) => (dueDate == null ? 'Set due date' : format(dueDate, 'MMM d, yyyy'));
