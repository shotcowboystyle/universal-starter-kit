import { wasKeyboardFocus } from '@repo/theme';
import { useHotkey } from '@tanstack/react-hotkeys';
import type { RegisterableHotkey } from '@tanstack/react-hotkeys';
import { useCallback, useState } from 'react';
import type { RefObject } from 'react';

import { hotkeyOr } from './guards';
import { activeKeyboardSession, focusedCardAt } from './kanban-board';
import type { DragSession } from './kanban-board';
import type { KanbanMoveDirection } from './kanban-dnd';
import type { KanbanColumn } from './kanban-shared';

/**
 * Configurable hotkey bindings for the Kanban component.
 */
export interface KanbanHotkeys {
  /** Move focus to next column (default: ArrowRight) */
  nextColumn?: RegisterableHotkey;
  /** Move focus to previous column (default: ArrowLeft) */
  prevColumn?: RegisterableHotkey;
  /** Move focus to next card within column (default: ArrowDown) */
  nextCard?: RegisterableHotkey;
  /** Move focus to previous card within column (default: ArrowUp) */
  prevCard?: RegisterableHotkey;
  /** Select the focused card (default: Enter) */
  select?: RegisterableHotkey;
  /** Lift / drop the focused card for keyboard drag-and-drop (default: Space) */
  lift?: RegisterableHotkey;
  /** Cancel an active keyboard drag (default: Escape) */
  cancel?: RegisterableHotkey;
}

/** Focused column / card cursor and the moves that clamp it. */
export const useBoardFocus = <T>(columns: KanbanColumn<T>[]) => {
  const [focusedCol, setFocusedCol] = useState(-1);
  const [focusedCard, setFocusedCard] = useState(-1);

  const handleContainerFocus = useCallback(() => {
    if (!wasKeyboardFocus()) {
      return;
    }
    setFocusedCol((prev) => Math.max(prev, 0));
    setFocusedCard((prev) => Math.max(prev, 0));
  }, []);

  /** Move column focus, then clamp the focused card into the new column. */
  const moveColumnFocus = (pickColumn: (prev: number) => number) => {
    setFocusedCol((prev) => {
      const next = pickColumn(prev);
      const colItems = columns[next]?.items ?? [];
      setFocusedCard((cardIdx) => (cardIdx < 0 ? 0 : Math.min(cardIdx, colItems.length - 1)));
      return next;
    });
  };

  /** Move card focus within the focused column (first press lands on the first card). */
  const moveCardFocus = (pickCard: (prev: number, count: number) => number) => {
    if (focusedCol < 0) {
      setFocusedCol(0);
      setFocusedCard(0);
      return;
    }
    const colItems = columns[focusedCol]?.items ?? [];
    setFocusedCard((prev) => pickCard(prev, colItems.length));
  };

  const handleCardFocus = useCallback((col: number, card: number) => {
    setFocusedCol(col);
    setFocusedCard(card);
  }, []);

  return { focusedCol, focusedCard, handleContainerFocus, moveColumnFocus, moveCardFocus, handleCardFocus };
};

type BoardFocus = ReturnType<typeof useBoardFocus>;

interface KanbanHotkeysOptions<T> {
  overrides: KanbanHotkeys | undefined;
  target: RefObject<HTMLElement | null>;
  dragRef: RefObject<DragSession<T> | null>;
  columns: KanbanColumn<T>[];
  focus: Pick<BoardFocus, 'focusedCol' | 'focusedCard' | 'moveColumnFocus' | 'moveCardFocus'>;
  moveKeyboardDrag: (direction: KanbanMoveDirection) => boolean;
  liftFocusedCard: () => boolean;
  endDrag: (commit: boolean) => void;
  onCardSelect: ((item: T, columnId: string) => void) | undefined;
}

/** Arrow keys move focus (or the lifted card), Enter selects or drops, Space lifts / drops, Escape cancels. */
export const useKanbanHotkeys = <T>({
  overrides,
  target,
  dragRef,
  columns,
  focus,
  moveKeyboardDrag,
  liftFocusedCard,
  endDrag,
  onCardSelect,
}: KanbanHotkeysOptions<T>) => {
  const hotkeyOpts = { target };
  const { focusedCol, focusedCard, moveColumnFocus, moveCardFocus } = focus;

  useHotkey(
    hotkeyOr(overrides, 'nextColumn', 'ArrowRight'),
    () => {
      if (moveKeyboardDrag('right')) {
        return;
      }
      moveColumnFocus((prev) => (prev < 0 ? 0 : Math.min(prev + 1, columns.length - 1)));
    },
    hotkeyOpts,
  );

  useHotkey(
    hotkeyOr(overrides, 'prevColumn', 'ArrowLeft'),
    () => {
      if (moveKeyboardDrag('left')) {
        return;
      }
      moveColumnFocus((prev) => (prev < 0 ? columns.length - 1 : Math.max(prev - 1, 0)));
    },
    hotkeyOpts,
  );

  useHotkey(
    hotkeyOr(overrides, 'nextCard', 'ArrowDown'),
    () => {
      if (moveKeyboardDrag('down')) {
        return;
      }
      moveCardFocus((prev, count) => (prev < 0 ? 0 : Math.min(prev + 1, count - 1)));
    },
    hotkeyOpts,
  );

  useHotkey(
    hotkeyOr(overrides, 'prevCard', 'ArrowUp'),
    () => {
      if (moveKeyboardDrag('up')) {
        return;
      }
      moveCardFocus((prev, count) => (prev < 0 ? count - 1 : Math.max(prev - 1, 0)));
    },
    hotkeyOpts,
  );

  useHotkey(
    hotkeyOr(overrides, 'select', 'Enter'),
    () => {
      if (activeKeyboardSession(dragRef.current)) {
        endDrag(true);
        return;
      }
      const hit = focusedCardAt(columns, focusedCol, focusedCard);
      if (hit) {
        onCardSelect?.(hit.item, hit.column.id);
      }
    },
    hotkeyOpts,
  );

  useHotkey(
    hotkeyOr(overrides, 'lift', 'Space'),
    () => {
      if (activeKeyboardSession(dragRef.current)) {
        endDrag(true);
        return;
      }
      liftFocusedCard();
    },
    hotkeyOpts,
  );

  useHotkey(
    hotkeyOr(overrides, 'cancel', 'Escape'),
    () => {
      if (activeKeyboardSession(dragRef.current)) {
        endDrag(false);
      }
    },
    hotkeyOpts,
  );
};
