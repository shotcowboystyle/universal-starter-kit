import { useEffect } from 'react';

import { useWorkspaceStore } from '@/stores/workspace-store';
import type { Board } from '@/types/db-interface';

interface BoardRefresh {
  refresh: () => Promise<unknown>;
  myBoards: Board[] | undefined;
  teamBoards: Board[] | undefined;
  loading: boolean;
}

/**
 * Keeps the boards fresh: fetches when an authenticated user has none (and nothing is loading),
 * and again whenever the tab becomes visible.
 */
export const useBoardRefresh = ({ refresh, myBoards, teamBoards, loading }: BoardRefresh): void => {
  const { userId } = useWorkspaceStore();

  // Ensure boards data is fetched when user is authenticated
  useEffect(() => {
    const isAuthenticated = userId !== null && userId !== '';
    const hasNoBoards = !myBoards?.length && !teamBoards?.length;
    if (isAuthenticated && !loading && hasNoBoards) {
      void refresh();
    }
  }, [userId, refresh, myBoards, teamBoards, loading]);

  // Handle data refresh on tab visibility change
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [refresh]);
};
