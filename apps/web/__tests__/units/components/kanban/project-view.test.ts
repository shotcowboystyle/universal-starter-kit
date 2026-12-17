import { describe, expect, it } from 'vitest';

import {
  areProjectPropsEqual,
  canDragTask,
  getUserDisplayName,
  projectMembersLabel,
} from '@/components/kanban/project/project-view';
import type { Project, Task, UserInfo } from '@/types/db-interface';

const user = (fields: Partial<UserInfo>): UserInfo =>
  // SAFETY: only the fields the helpers read are populated.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial fixture
  ({ _id: 'u', ...fields }) as UserInfo;

const task = (id: string, fields: Partial<Task> = {}): Task =>
  // SAFETY: only the fields the helpers read are populated.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial fixture
  ({ _id: id, ...fields }) as Task;

const project = (fields: Partial<Project> = {}): Project =>
  // SAFETY: only the fields the helpers read are populated.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial fixture
  ({ _id: 'p', title: 'T', description: 'D', ...fields }) as Project;

describe(getUserDisplayName, () => {
  it('falls back through name, email and a placeholder', () => {
    expect(getUserDisplayName(null)).toBe('Unassigned');
    expect(getUserDisplayName(undefined)).toBe('Unassigned');
    expect(getUserDisplayName('')).toBe('Unassigned');
    expect(getUserDisplayName('some-id')).toBe('some-id');
    expect(getUserDisplayName(user({ name: 'Ada', email: 'a@x.io' }))).toBe('Ada');
    expect(getUserDisplayName(user({ name: '', email: 'a@x.io' }))).toBe('a@x.io');
    expect(getUserDisplayName(user({ name: '', email: '' }))).toBe('Unknown User');
  });
});

describe(projectMembersLabel, () => {
  it('joins member display names', () => {
    expect(projectMembersLabel([user({ name: 'Ada' }), 'bob-id'])).toBe('Ada, bob-id');
  });

  it('is empty without members', () => {
    expect(projectMembersLabel([])).toBe('');
    // SAFETY: simulates an API payload missing the members array.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- deliberate malformed payload
    expect(projectMembersLabel(undefined as unknown as Project['members'])).toBe('');
  });
});

describe(canDragTask, () => {
  const mine = task('t', { creator: user({ _id: 'me' }), assignee: user({ _id: 'other' }) });

  it('allows board owners, the creator and the assignee', () => {
    expect(canDragTask(mine, true, 'nobody')).toBe(true);
    expect(canDragTask(mine, false, 'me')).toBe(true);
    expect(canDragTask(mine, false, 'other')).toBe(true);
  });

  it('refuses everyone else, including tasks without assignee or creator', () => {
    expect(canDragTask(mine, false, 'nobody')).toBe(false);
    expect(canDragTask(task('bare'), false, 'me')).toBe(false);
  });
});

describe(areProjectPropsEqual, () => {
  const base = { project: project(), tasks: [task('a'), task('b')], isOverlay: false };

  it('is equal for the same project, task ids and overlay flag', () => {
    expect(areProjectPropsEqual(base, { ...base, project: project(), tasks: [task('a'), task('b')] })).toBe(true);
  });

  it.each([
    ['id', { project: project({ _id: 'q' }) }],
    ['title', { project: project({ title: 'New' }) }],
    ['description', { project: project({ description: 'New' }) }],
    ['task ids', { tasks: [task('a'), task('c')] }],
    ['task count', { tasks: [task('a')] }],
    ['overlay flag', { isOverlay: true }],
  ])('differs when the %s changes', (_label, change) => {
    expect(areProjectPropsEqual(base, { ...base, ...change })).toBe(false);
  });
});
