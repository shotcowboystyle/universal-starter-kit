// Project-related types and constants that are used across the application

export interface CreateProjectInput {
  title: string;
  description: string | null;
  boardId: string;
  owner: string;
  orderInBoard?: number;
}

export interface UpdateProjectInput {
  title?: string;
  description?: string | null;
  dueDate?: string;
  assigneeId?: string | null;
  orderInBoard?: number;
}

export { PROJECT_KEYS } from '@repo/store';
