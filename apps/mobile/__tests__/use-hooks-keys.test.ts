import { BOARD_KEYS, PROJECT_KEYS, TASK_KEYS } from '@repo/store';
import { describe, it, expect } from 'vitest';

describe('hook keys', () => {
  it('should generate correct BOARD_KEYS', () => {
    expect(BOARD_KEYS.all).toStrictEqual(['boards']);
    expect(BOARD_KEYS.detail('1')).toContain('1');
  });

  it('should generate correct PROJECT_KEYS', () => {
    expect(PROJECT_KEYS.all).toStrictEqual(['projects']);
    expect(PROJECT_KEYS.list('b1')).toContainEqual({ boardId: 'b1' });
  });

  it('should generate correct TASK_KEYS', () => {
    expect(TASK_KEYS.all).toStrictEqual(['tasks']);
    expect(TASK_KEYS.list({ project: 'p1' })).toContainEqual({ project: 'p1' });
  });
});
