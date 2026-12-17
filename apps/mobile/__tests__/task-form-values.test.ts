import { TaskStatus } from '@repo/store';
import type { Task, User } from '@repo/store';
import { describe, expect, it } from 'vitest';

import { assigneeDisplayName, formatDueDate, taskFormValues } from '@/lib/task-form-values';

const task = (fields: Record<string, unknown>) =>
  // SAFETY: only the fields taskFormValues reads are populated.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial fixture
  ({ title: 'T', status: TaskStatus.DONE, ...fields }) as unknown as Task;

describe(taskFormValues, () => {
  it('maps a fully populated task', () => {
    expect(
      taskFormValues(
        task({ description: 'D', assignee: { _id: 'u1' }, dueDate: new Date(2026, 0, 5) as unknown as Task['dueDate'] }),
      ),
    ).toStrictEqual({
      title: 'T',
      description: 'D',
      status: TaskStatus.DONE,
      assigneeId: 'u1',
      dueDate: new Date(2026, 0, 5),
    });
  });

  it('normalizes missing description, assignee and due date', () => {
    expect(taskFormValues(task({ dueDate: null }))).toStrictEqual({
      title: 'T',
      description: '',
      status: TaskStatus.DONE,
      assigneeId: null,
      dueDate: null,
    });
  });
});

describe(assigneeDisplayName, () => {
  // SAFETY: only `_id` and `name` are read by the helper.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial fixture
  const user = (_id: string, name: string) => ({ _id, name }) as User;

  it('names the selected user', () => {
    expect(assigneeDisplayName([user('a', 'Ada')], 'a')).toBe('Ada');
  });

  it.each([null, 'unknown'])('is Unassigned for %j', (assigneeId) => {
    expect(assigneeDisplayName([user('a', 'Ada')], assigneeId)).toBe('Unassigned');
  });

  it('is Unassigned for a user without a name', () => {
    expect(assigneeDisplayName([user('a', '')], 'a')).toBe('Unassigned');
  });
});

describe(formatDueDate, () => {
  it('formats a date or prompts to set one', () => {
    expect(formatDueDate(new Date(2026, 0, 5))).toBe('Jan 5, 2026');
    expect(formatDueDate(null)).toBe('Set due date');
  });
});
