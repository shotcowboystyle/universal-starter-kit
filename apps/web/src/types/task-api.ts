export type { CreateTaskInput, UpdateTaskInput } from '@repo/store';
export { TASK_KEYS } from '@repo/store';

export interface TaskPermissions {
  canView: boolean;
  canEdit: boolean;
  canDelete: boolean;
}
