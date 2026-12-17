import type { MergeOutcome } from './merge';

/** True when the merge changed nothing and left no conflicts: the project already carries the update. */
export const isNoopMerge = (outcome: Pick<MergeOutcome, 'changed' | 'conflicts'>): boolean =>
  !outcome.changed && outcome.conflicts.length === 0;
