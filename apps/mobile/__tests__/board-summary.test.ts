import type { Board } from '@repo/store';
import { describe, expect, it } from 'vitest';

import { boardSummary } from '@/lib/board-summary';

const board = (fields: Record<string, unknown>) =>
  // SAFETY: only the fields boardSummary reads are populated.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial fixture
  ({ title: 'B', projects: [], members: [], owner: 'o1', ...fields }) as unknown as Board;

describe(boardSummary, () => {
  it('joins project titles and member names', () => {
    const summary = boardSummary(
      board({ projects: [{ title: 'A' }, { title: 'B' }], members: [{ name: 'Ada' }, { name: 'Bob' }] }),
    );

    expect(summary.projects).toBe('A / B');
    expect(summary.members).toBe('Ada, Bob');
  });

  it('shows 0 projects and no members when the lists are empty or missing', () => {
    expect(boardSummary(board({}))).toMatchObject({ projects: '0', members: '' });
    expect(boardSummary(board({ projects: undefined, members: undefined }))).toMatchObject({
      projects: '0',
      members: '',
    });
  });

  it('names the owner from an id, a populated user, or Unknown', () => {
    expect(boardSummary(board({ owner: 'o1' })).owner).toBe('o1');
    expect(boardSummary(board({ owner: { name: 'Ada' } })).owner).toBe('Ada');
    expect(boardSummary(board({ owner: { name: '' } })).owner).toBe('Unknown');
    expect(boardSummary(board({ owner: undefined })).owner).toBe('Unknown');
  });

  it('treats an empty description as missing', () => {
    expect(boardSummary(board({ description: 'text' })).description).toBe('text');
    expect(boardSummary(board({ description: '' })).description).toBeUndefined();
    expect(boardSummary(board({})).description).toBeUndefined();
  });
});
