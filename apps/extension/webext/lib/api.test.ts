import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from './api';
import { useAuthStore } from './auth';

vi.mock<object>(import('webextension-polyfill'), () => {
  const memory = new Map<string, string>();
  return {
    default: {
      storage: {
        local: {
          get: async (key: string) => ({ [key]: memory.get(key) }),
          set: async (items: Record<string, string>) => {
            for (const [key, value] of Object.entries(items)) {
              memory.set(key, value);
            }
          },
          remove: async (key: string) => {
            memory.delete(key);
          },
        },
      },
    },
  };
});

const session = { accessToken: 'token-123', user: { _id: 'u1', name: 'Mark', email: 'mark@example.com' } };
const fetchMock = vi.fn<typeof fetch>();

describe('extension api client', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    useAuthStore.getState().setSession(session);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('sends the stored bearer token', async () => {
    fetchMock.mockResolvedValueOnce(Response.json([]));
    await api.getTasks('p1');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('http://api.test/tasks?projectId=p1');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer token-123');
  });

  it('merges my and team boards', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ myBoards: [{ _id: 'b1' }], teamBoards: [{ _id: 'b2' }] }));
    const boards = await api.getBoards();
    expect(boards.map(({ _id }) => _id)).toStrictEqual(['b1', 'b2']);
  });

  it('maps the login response to a session', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ access_token: 'new-token', user: session.user }));
    await expect(api.login('mark@example.com')).resolves.toStrictEqual({
      accessToken: 'new-token',
      user: session.user,
    });
  });

  it('signs out when the API answers 401', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ message: 'Unauthorized' }, { status: 401 }));
    await expect(api.getBoards()).rejects.toThrow('Unauthorized');
    expect(useAuthStore.getState().session).toBeNull();
  });

  it('keeps the session on other errors', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ message: 'Boom' }, { status: 500 }));
    await expect(api.createTask({ title: 't', board: 'b1', project: 'p1' })).rejects.toThrow('Boom');
    expect(useAuthStore.getState().session).toStrictEqual(session);
  });
});
