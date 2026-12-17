import type {
  BoardSliceState,
  FilterSliceState,
  ProjectSliceState,
  ResetSliceState,
  TaskSliceState,
  UserSliceState,
} from '@repo/store';

export type WorkspaceState = UserSliceState &
  FilterSliceState &
  ResetSliceState &
  BoardSliceState &
  ProjectSliceState &
  TaskSliceState;
