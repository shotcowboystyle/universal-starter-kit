import { ensureKeyboardModalityTracking } from '@repo/theme';
import React, { useId } from 'react';
import { Text, View, XStack } from 'tamagui';
import type { TransitionProp } from 'tamagui';

import { AsyncBoundary } from '../layouts/AsyncBoundary';
import { ScrollView } from '../ScrollView';

import { useDomRefCallback } from './dom-interop';
import { useKanbanDrag } from './kanban-board';
import type { DragSession, SettleSession } from './kanban-board';
import { useBoardFocus, useKanbanHotkeys } from './kanban-board-keyboard';
import type { KanbanHotkeys } from './kanban-board-keyboard';
import { KanbanColumnView, KanbanDragOverlay } from './kanban-column';
import type { KanbanDragRenderContext } from './kanban-column';
import type { KanbanBaseProps } from './kanban-shared';
import { kanbanBoardState, splitKanbanProps, useKanbanBoardBasics } from './kanban-shared';

export type { KanbanColumn } from './kanban-shared';
export type { KanbanHotkeys } from './kanban-board-keyboard';

/**
 * Props for the generic Kanban component.
 *
 * @template T - The card item type
 */
export interface KanbanProps<T> extends KanbanBaseProps<T> {
  /** Configurable keyboard shortcut overrides */
  hotkeys?: KanbanHotkeys;
}

/** The columns each column view needs while a drag is active. */
const dragRenderContext = <T,>(drag: DragSession<T> | null): KanbanDragRenderContext | null =>
  drag && {
    sourceColumnId: drag.sourceColumnId,
    sourceIndex: drag.sourceIndex,
    size: drag.size,
    target: drag.target,
    keyboard: drag.mode === 'keyboard',
  };

interface OverlayLayerProps<T> {
  drag: DragSession<T> | null;
  settle: SettleSession<T> | null;
  transition: TransitionProp | undefined;
  renderCard: (item: T) => React.ReactNode;
  overlayApiRef: React.RefObject<{ setPointer: (x: number, y: number) => void } | null>;
}

/** The lifted card's overlay while dragging, or while it settles into place. */
const KanbanOverlayLayer = <T,>({ drag, settle, transition, renderCard, overlayApiRef }: OverlayLayerProps<T>) => {
  const session = drag ?? settle;
  if (!session) {
    return null;
  }
  return (
    <KanbanDragOverlay
      phase={drag ? drag.mode : 'settling'}
      width={session.width}
      height={session.height}
      initialPos={drag?.initialPos}
      keyboardPos={drag?.keyboardPos}
      settleTo={settle?.to}
      transition={transition}
      registerApi={(api) => {
        overlayApiRef.current = api;
      }}>
      {renderCard(session.item)}
    </KanbanDragOverlay>
  );
};

/**
 * Generic Kanban board component with column-level virtualization,
 * keyboard navigation, and Trello-class drag-and-drop motion.
 *
 * Drag anatomy (A-GESTURE / Axiom 4):
 * - The lifted card renders as a board-level overlay that tracks the pointer
 *   1:1 (no tween while tracking); lift scale/rotate/shadow tween in with
 *   `knobProps.transition`.
 * - Siblings make room with transform-only FLIP displacement driven by the
 *   same transition token, so the identical math is native-driver safe.
 * - Drops and cancels settle with a tween — nothing teleports;
 *   `animation=none` collapses every decorative tween while 1:1 tracking
 *   keeps working (Axiom 3 NULL).
 * - Keyboard drag follows the WAI-ARIA pattern: Space lifts, arrows move,
 *   Space/Enter drops, Escape cancels, with aria-live announcements.
 *
 * @template T - The card item type
 *
 * @example
 * ```tsx
 * <Kanban
 *   columns={[
 *     { id: 'todo', title: 'To Do', items: todoItems },
 *     { id: 'in-progress', title: 'In Progress', items: progressItems },
 *     { id: 'done', title: 'Done', items: doneItems },
 *   ]}
 *   renderCard={(item) => <Text>{item.title}</Text>}
 *   onCardMove={(item, from, to, toIndex) => moveCard(item, to, toIndex)}
 *   onCardReorder={(item, column, from, to) => reorderCard(item, column, to)}
 * />
 * ```
 */
export const Kanban = <T,>(props: KanbanProps<T>) => {
  const { columns, renderCard, onCardSelect, renderColumnActions, boardEnd, onLoadMore, getItemKey } = props;
  const { hasMore = false, isLoading = false, error = null, onRetry, overscan = 5, hotkeys: hotkeyOverrides } = props;
  const { t, knobProps, emptyColumnMessage, columnWidth, minColumnHeight, estimateSize } = useKanbanBoardBasics({
    columnWidth: props.columnWidth,
    minColumnHeight: props.minColumnHeight,
    estimateSize: props.estimateSize,
    emptyColumnMessage: props.emptyColumnMessage,
  });
  const kanbanId = useId();
  if (typeof document !== 'undefined') {
    ensureKeyboardModalityTracking();
  }
  const focus = useBoardFocus(columns);
  const board = useKanbanDrag({
    columns,
    onCardMove: props.onCardMove,
    onCardReorder: props.onCardReorder,
    getItemKey,
    getItemLabel: props.getItemLabel,
    estimateSize,
    focusedCol: focus.focusedCol,
    focusedCard: focus.focusedCard,
    t,
  });
  const { refs, state } = board;
  const containerViewRef = useDomRefCallback(refs.containerRef);
  useKanbanHotkeys({
    overrides: hotkeyOverrides,
    target: refs.containerRef,
    dragRef: refs.dragRef,
    columns,
    focus,
    moveKeyboardDrag: board.moveKeyboardDrag,
    liftFocusedCard: board.liftFocusedCard,
    endDrag: board.endDrag,
    onCardSelect,
  });

  const { boardLoading, boardEmpty } = kanbanBoardState(columns, error, isLoading);
  const dragContext = dragRenderContext(state.drag);
  const stackProps = splitKanbanProps<T, KanbanProps<T>>(props);

  return (
    <AsyncBoundary
      loading={boardLoading}
      empty={boardEmpty}
      error={error}
      onRetry={onRetry}
      layout="kanban"
      emptyTitle="No columns"
      {...stackProps}>
      <View
        ref={containerViewRef}
        tabIndex={0}
        role="grid"
        aria-label={t('Kanban board')}
        outlineWidth={0}
        onFocus={focus.handleContainerFocus}
        position="relative">
        <ScrollView
          ref={refs.boardScrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}>
          <XStack {...knobProps.gap}>
            {/* oxlint-disable-next-line react/refs -- ref objects are handed to the columns, never read during render */}
            {columns.map((column, colIndex) => (
              <KanbanColumnView
                key={column.id}
                kanbanId={kanbanId}
                column={column}
                columnIndex={colIndex}
                focusedColumnIndex={focus.focusedCol}
                focusedCardIndex={focus.focusedCard}
                renderCard={renderCard}
                columnWidth={columnWidth}
                minColumnHeight={minColumnHeight}
                estimateSize={estimateSize}
                overscan={overscan}
                emptyColumnMessage={emptyColumnMessage}
                onCardSelect={onCardSelect}
                onCardPointerDown={board.canDrag ? board.handleCardPointerDown : undefined}
                suppressClickRef={refs.suppressClickRef}
                registerColumn={board.registerColumn}
                drag={dragContext}
                settlingKey={state.settle?.itemKey}
                renderColumnActions={renderColumnActions}
                onLoadMore={onLoadMore}
                getItemKey={getItemKey}
                hasMore={hasMore}
                isLoading={isLoading}
                onCardFocus={focus.handleCardFocus}
              />
            ))}
            {boardEnd}
          </XStack>
        </ScrollView>

        <KanbanOverlayLayer
          drag={state.drag}
          settle={state.settle}
          transition={knobProps.transition}
          renderCard={renderCard}
          // oxlint-disable-next-line react/refs -- ref object handed to the overlay layer, never read during render
          overlayApiRef={refs.overlayApiRef}
        />

        {/* Screen-reader drag announcements (WAI-ARIA drag pattern) */}
        <View
          aria-live="assertive"
          aria-atomic
          data-kanban-announcer
          position="absolute"
          width={1}
          height={1}
          overflow="hidden"
          opacity={0}
          pointerEvents="none">
          <Text>{state.announcement}</Text>
        </View>
      </View>
    </AsyncBoundary>
  );
};
