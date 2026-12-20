import { useResolvedKnobs } from '@repo/theme';
import { useCallback, useRef } from 'react';
import type { ReactNode } from 'react';
import type { YStackProps } from 'tamagui';

import { useTranslation } from '../shared/i18n';

import type { KanbanBoardColumnSnapshot, KanbanDropResult } from './kanban-dnd';

/**
 * A column definition for the Kanban board.
 *
 * @template T - The card item type
 */
export interface KanbanColumn<T> {
  /** Unique column identifier */
  id: string;
  /** Display title for the column header */
  title: string;
  /** Cards in this column */
  items: T[];
  /** Optional color for the column header */
  color?: string;
}

/**
 * Props shared by the web and native Kanban boards (each adds its own
 * `hotkeys` shape).
 *
 * @template T - The card item type
 */
export interface KanbanBaseProps<T> extends Omit<YStackProps, 'children' | 'columns'> {
  /** Column definitions with their items */
  columns: KanbanColumn<T>[];
  /** Render function for each card */
  renderCard: (item: T) => React.ReactNode;
  /**
   * Called when a card is moved between columns. `toIndex` is the insertion
   * position inside the destination column (0-based).
   */
  onCardMove?: (item: T, fromColumn: string, toColumn: string, toIndex?: number) => void;
  /**
   * Called when a card is reordered inside its own column. Without this
   * handler, same-column drops settle back to their origin.
   */
  onCardReorder?: (item: T, columnId: string, fromIndex: number, toIndex: number) => void;
  /** Called when a card is selected via keyboard or click */
  onCardSelect?: (item: T, columnId: string) => void;
  /**
   * Per-column actions (quick-add, column menu…) anchored in the column
   * header after the count. Icon-only actions must carry their own
   * accessible names — the board renders the slot as-is.
   */
  renderColumnActions?: (column: KanbanColumn<T>) => ReactNode;
  /**
   * Rendered after the last column inside the horizontal scroller — the
   * anchored home for board-level affordances like "Add column".
   */
  boardEnd?: ReactNode;
  /** Called when user scrolls near the bottom (infinite scroll) */
  onLoadMore?: () => void;
  /** Stable key extractor for virtualized cards (defaults to the item index) */
  getItemKey?: (item: T, index: number) => string | number;
  /** Human label for a card, used in screen-reader drag announcements */
  getItemLabel?: (item: T) => string;
  /** Whether more items are available */
  hasMore?: boolean;
  /** Whether data is loading */
  isLoading?: boolean;
  /**
   * Failed board load. Wins over empty columns — never shows empty chrome;
   * column count badges are suppressed.
   */
  error?: Error | ReactNode;
  /** Retry handler for the default error UI. */
  onRetry?: () => void;
  /** Column width in pixels (default: 280) */
  columnWidth?: number;
  /** Minimum column height in pixels (default: 400) */
  minColumnHeight?: number;
  /** Estimated size of each card in pixels for virtualization (default: 80) */
  estimateSize?: number;
  /** Number of items to render outside visible area (default: 5) */
  overscan?: number;
  /** Message shown when a column has no items */
  emptyColumnMessage?: string;
}

/** Board geometry per size-knob step: `$3` compact, `$5` roomy, anything else default. */
const SIZE_STEPS = {
  '3': { columnWidth: 240, minColumnHeight: 320, estimateSize: 64 },
  '5': { columnWidth: 320, minColumnHeight: 480, estimateSize: 96 },
  default: { columnWidth: 280, minColumnHeight: 400, estimateSize: 80 },
} as const;

/** Knob-derived board geometry, with explicit props winning over the size step. */
export const useKanbanBoardBasics = ({
  columnWidth,
  minColumnHeight,
  estimateSize,
  emptyColumnMessage,
}: Pick<KanbanBaseProps<unknown>, 'columnWidth' | 'minColumnHeight' | 'estimateSize' | 'emptyColumnMessage'>) => {
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  const sz = knobProps.sizeToken;
  const steps = SIZE_STEPS[sz === '3' || sz === '5' ? sz : 'default'];
  return {
    t,
    knobProps,
    emptyColumnMessage: emptyColumnMessage ?? t('No items'),
    columnWidth: columnWidth ?? steps.columnWidth,
    minColumnHeight: minColumnHeight ?? steps.minColumnHeight,
    estimateSize: estimateSize ?? steps.estimateSize,
  };
};

/** Board-level load state: an error wins over loading and over empty. */
export const kanbanBoardState = <T>(columns: KanbanColumn<T>[], error: Error | ReactNode, isLoading = false) => {
  const hasError = Boolean(error);
  return {
    boardLoading: !hasError && isLoading && columns.every((c) => c.items.length === 0),
    boardEmpty: !hasError && columns.length === 0,
  };
};

/** Column id / title / count triples the drag announcements describe. */
export const kanbanBoardSnapshot = <T>(columns: KanbanColumn<T>[]): KanbanBoardColumnSnapshot[] =>
  columns.map((c) => ({ id: c.id, title: c.title, count: c.items.length }));

/** Report a committed drop: a cross-column move, or a reorder inside the column. */
/** An emitted drop only commits when its kind (move / reorder) has a handler. */
export const canEmitDrop = <T>(
  resolved: KanbanDropResult,
  handlers: Pick<KanbanBaseProps<T>, 'onCardMove' | 'onCardReorder'>,
): boolean => {
  if (!resolved.commit) {
    return false;
  }
  const crossColumn = resolved.to.columnId !== resolved.from.columnId;
  return Boolean(crossColumn ? handlers.onCardMove : handlers.onCardReorder);
};

export const emitKanbanDrop = <T>(
  item: T,
  resolved: KanbanDropResult,
  handlers: Pick<KanbanBaseProps<T>, 'onCardMove' | 'onCardReorder'>,
) => {
  if (resolved.to.columnId === resolved.from.columnId) {
    handlers.onCardReorder?.(item, resolved.from.columnId, resolved.from.index, resolved.to.index);
  } else {
    handlers.onCardMove?.(item, resolved.from.columnId, resolved.to.columnId, resolved.to.index);
  }
};

/** Auto-scroll frame handle plus its cancel. */
export const useAutoScrollStop = () => {
  const autoScrollRafRef = useRef<number | null>(null);
  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current != null) {
      cancelAnimationFrame(autoScrollRafRef.current);
    }
    autoScrollRafRef.current = null;
  }, []);
  return { autoScrollRafRef, stopAutoScroll };
};

/** Runs `frame` on every animation frame until it returns false; `rafRef` always holds the pending frame or null. */
export const runFrameLoop = (rafRef: { current: number | null }, frame: () => boolean): void => {
  const tick = () => {
    rafRef.current = frame() ? requestAnimationFrame(tick) : null;
  };
  rafRef.current = requestAnimationFrame(tick);
};

/** Board props that only shape the board; what is left spreads onto the async boundary's stack. */
export const splitKanbanProps = <T, P extends KanbanBaseProps<T> & { hotkeys?: object }>({
  columns: _columns,
  renderCard: _renderCard,
  onCardMove: _onCardMove,
  onCardReorder: _onCardReorder,
  onCardSelect: _onCardSelect,
  renderColumnActions: _renderColumnActions,
  boardEnd: _boardEnd,
  onLoadMore: _onLoadMore,
  getItemKey: _getItemKey,
  getItemLabel: _getItemLabel,
  hasMore: _hasMore,
  isLoading: _isLoading,
  error: _error,
  onRetry: _onRetry,
  columnWidth: _columnWidth,
  minColumnHeight: _minColumnHeight,
  estimateSize: _estimateSize,
  overscan: _overscan,
  emptyColumnMessage: _emptyColumnMessage,
  hotkeys: _hotkeys,
  ...stackProps
}: P) => stackProps;
