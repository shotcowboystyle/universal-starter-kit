import { useCallback, useRef } from 'react';

import { usePathname, useRouter } from '@/i18n/navigation';

/**
 * Click/delete handlers for the board cards. Boards deleted in this session are
 * remembered so the click that bubbles up from the delete flow does not navigate
 * to a board that no longer exists.
 */
export const useBoardHandlers = (refresh: () => Promise<unknown>) => {
  const router = useRouter();
  const pathname = usePathname();
  const recentlyDeleted = useRef(new Set<string>());

  // Navigate to a board unless it was just deleted. Clicks inside the actions
  // menu never reach here (see stopCardPress in BoardOverview).
  const handleBoardClick = useCallback(
    (boardId: string) => {
      if (boardId !== '' && !recentlyDeleted.current.has(boardId)) {
        router.push(`/boards/${boardId}`);
      }
    },
    [router],
  );

  const handleBoardDelete = useCallback(
    (boardId: string) => {
      recentlyDeleted.current.add(boardId);

      // Immediately redirect to /boards if we're on a board page
      if (pathname.includes(`/board/`)) {
        router.push('/boards');
        return;
      }

      void refresh();

      // Force a hard refresh to ensure we're on the correct page
      if (pathname.endsWith('/boards')) {
        router.refresh();
      } else {
        router.push('/boards');
      }
    },
    [refresh, router, pathname],
  );

  return { handleBoardClick, handleBoardDelete };
};
