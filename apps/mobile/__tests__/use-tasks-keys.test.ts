import { TASK_KEYS } from '@repo/store';
import { describe, it, expect } from 'vitest';

describe('useTasks constants', () => {
  it('should generate correct keys', () => {
    expect(TASK_KEYS.all).toStrictEqual(['tasks']);
    expect(TASK_KEYS.lists()).toContain('list');
    expect(TASK_KEYS.list({ project: 'p1' })).toContainEqual({ project: 'p1' });
    expect(TASK_KEYS.detail('t1')).toContain('t1');
  });
});
