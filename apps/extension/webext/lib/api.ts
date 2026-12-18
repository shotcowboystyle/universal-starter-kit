import { buildAuthHeaders, parseSuccessResponse, throwResponseError, withTaskFilters } from '@repo/store';
import type { Board, CreateTaskInput, Session, Task, UserInfo } from '@repo/store';

import { useAuthStore } from './auth';

const API_URL = import.meta.env.VITE_API_URL;
const UNAUTHORIZED = 401;

const request = async <T>(url: string, init: RequestInit = {}): Promise<T> => {
  const token = useAuthStore.getState().session?.accessToken ?? null;
  const response = await fetch(url, { ...init, headers: buildAuthHeaders(init.headers, token) });
  if (!response.ok) {
    if (response.status === UNAUTHORIZED) {
      useAuthStore.getState().clear();
    }
    await throwResponseError(response);
  }
  return await parseSuccessResponse<T>(response, false);
};

export const api = {
  login: async (email: string): Promise<Session> => {
    const { access_token: accessToken, user } = await request<{ access_token: string; user: UserInfo }>(
      `${API_URL}/auth/login`,
      { method: 'POST', body: JSON.stringify({ email }) },
    );
    return { accessToken, user };
  },
  getBoards: async (): Promise<Board[]> => {
    const { myBoards, teamBoards } = await request<{ myBoards: Board[]; teamBoards: Board[] }>(`${API_URL}/boards`);
    return [...myBoards, ...teamBoards];
  },
  getTasks: async (projectId?: string): Promise<Task[]> =>
    await request<Task[]>(withTaskFilters(`${API_URL}/tasks`, projectId)),
  createTask: async (input: CreateTaskInput): Promise<Task> =>
    await request<Task>(`${API_URL}/tasks`, { method: 'POST', body: JSON.stringify(input) }),
};
