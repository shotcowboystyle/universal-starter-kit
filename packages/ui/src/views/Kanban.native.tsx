import React, { useId } from 'react';
import { Animated } from 'react-native';
import { View, XStack } from 'tamagui';

import { AsyncBoundary } from '../layouts/AsyncBoundary';
import { ScrollView } from '../ScrollView';
import { Card } from '../surfaces';

import { KanbanColumnView } from './kanban-native-column';
import { useNativeKanban } from './kanban-native-drag';
import type { NativeDragSession } from './kanban-native-math';
import { resolveSpringToken } from './kanban-native-math';
import type { KanbanBaseProps } from './kanban-shared';
import { kanbanBoardState, splitKanbanProps, useKanbanBoardBasics } from './kanban-shared';

export type { KanbanColumn } from './kanban-shared';

/**
 * Configurable hotkey bindings for the Kanban component.
 * Note: Hotkeys are only supported on web platform.
 */
export interface KanbanHotkeys {
  /** Move focus to next column (default: ArrowRight) */
  nextColumn?: string;
  /** Move focus to previous column (default: ArrowLeft) */
  prevColumn?: string;
  /** Move focus to next card within column (default: ArrowDown) */
  nextCard?: string;
  /** Move focus to previous card within column (default: ArrowUp) */
  prevCard?: string;
  /** Select the focused card (default: Enter) */
  select?: string;
  /** Lift / drop the focused card (web only, default: Space) */
  lift?: string;
  /** Cancel an active keyboard drag (web only, default: Escape) */
  cancel?: string;
}

/**
 * Props for the generic Kanban component.
 *
 * @template T - The card item type
 */
export interface KanbanProps<T> extends KanbanBaseProps<T> {
  /** Configurable keyboard shortcut overrides (web only) */
  hotkeys?: KanbanHotkeys;
}

/**
 * Props for the generic Kanban component.
 *
 * @template T - The card item type
 */
export interface KanbanProps<T> extends KanbanBaseProps<T> {
  /** Configurable keyboard shortcut overrides (web only) */
  hotkeys?: KanbanHotkeys;
}

// Raised drag shadow — house $4 elevation tier (blur = 2 x y-offset, Axiom 14).
const LIFT_SHADOW = {
  shadowColor: '#000',
  shadowOffset: { width: 0, height: 10 },
  shadowOpacity: 0.15,
  shadowRadius: 20,
  elevationAndroid: 8,
} as const;

interface DragGhostProps<T> {
  drag: NativeDragSession<T>;
  ghost: ReturnType<typeof useNativeKanban<T>>['ghost'];
  columnWidth: number;
  renderCard: (item: T) => React.ReactNode;
}

/** Drag ghost: 1:1 finger tracking + lift transforms (A-GESTURE). */
const DragGhost = <T,>({ drag, ghost, columnWidth, renderCard }: DragGhostProps<T>) => (
  <Animated.View
    pointerEvents="none"
    style={{
      position: 'absolute',
      top: 0,
      left: 0,
      width: columnWidth,
      zIndex: 1000,
      transform: [
        { translateX: ghost.ghostPos.x },
        { translateY: ghost.ghostPos.y },
        {
          scale: ghost.liftValue.interpolate({
            inputRange: [0, 1],
            outputRange: [1, 1.03],
          }),
        },
        {
          rotate: ghost.liftValue.interpolate({
            inputRange: [0, 1],
            outputRange: ['0deg', '2.5deg'],
          }),
        },
      ],
    }}>
    <View padding="1">
      <Card
        overflow="hidden"
        {...LIFT_SHADOW}>
        {renderCard(drag.item)}
      </Card>
    </View>
  </Animated.View>
);

/**
 * Generic Kanban board component with column-level virtualization.
 * Native implementation using FlashList plus responder-system drag-and-drop.
 *
 * Drag anatomy mirrors the web contract with transforms only (the RN driver
 * cannot animate layout props — Axiom 4): long-press lifts (scale/rotate/
 * shadow), the ghost tracks the finger 1:1 via `Animated.ValueXY.setValue`,
 * siblings displace with translate offsets from the shared `kanbanDnd` math,
 * and drops/cancels settle with `Animated.spring` using the canonical
 * animation vocabulary. `animation=none` lands everything instantly while
 * 1:1 tracking keeps working (A-GESTURE).
 *
 * @template T - The card item type
 */
export const Kanban = <T,>(props: KanbanProps<T>) => {
  const { columns, renderCard, onCardMove, onCardReorder, onCardSelect, renderColumnActions, boardEnd } = props;
  const { onLoadMore, getItemKey, getItemLabel, onRetry } = props;
  const { hasMore = false, isLoading = false, error = null, overscan = 5 } = props;
  const { knobProps, emptyColumnMessage, columnWidth, minColumnHeight, estimateSize } = useKanbanBoardBasics({
    columnWidth: props.columnWidth,
    minColumnHeight: props.minColumnHeight,
    estimateSize: props.estimateSize,
    emptyColumnMessage: props.emptyColumnMessage,
  });
  const kanbanId = useId();
  const { boardLoading, boardEmpty } = kanbanBoardState(columns, error, isLoading);
  const native = useNativeKanban({
    columns,
    onCardMove,
    onCardReorder,
    onCardSelect,
    getItemLabel,
    springToken: resolveSpringToken(knobProps.transition),
    columnWidth,
    estimateSize,
  });
  const { drag, canDrag, boardScrollRef, ghost, getHandle, getCardDragProps } = native;
  const { handleContainerRef, handleBoardScroll } = native;
  const dragActive = drag !== null && drag.settling !== true;

  return (
    <AsyncBoundary
      loading={boardLoading}
      empty={boardEmpty}
      error={error}
      onRetry={onRetry}
      layout="kanban"
      emptyTitle="No columns"
      {...splitKanbanProps<T, KanbanProps<T>>(props)}>
      <View
        flex={1}
        position="relative"
        ref={handleContainerRef}>
        <ScrollView
          ref={boardScrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          scrollEnabled={!dragActive}
          onScroll={handleBoardScroll}
          scrollEventThrottle={64}>
          <XStack {...knobProps.gap}>
            {columns.map((column, colIndex) => (
              <KanbanColumnView
                key={column.id}
                kanbanId={kanbanId}
                column={column}
                columnIndex={colIndex}
                renderCard={renderCard}
                columnWidth={columnWidth}
                minColumnHeight={minColumnHeight}
                estimateSize={estimateSize}
                overscan={overscan}
                emptyColumnMessage={emptyColumnMessage}
                onLoadMore={onLoadMore}
                getItemKey={getItemKey}
                hasMore={hasMore}
                isLoading={isLoading}
                onCardSelect={onCardSelect}
                renderColumnActions={renderColumnActions}
                getCardDragProps={canDrag ? getCardDragProps : undefined}
                handle={getHandle(column.id)}
                drag={drag}
                scrollEnabled={!dragActive}
              />
            ))}
            {boardEnd}
          </XStack>
        </ScrollView>

        {drag && (
          <DragGhost
            drag={drag}
            ghost={ghost}
            columnWidth={columnWidth}
            renderCard={renderCard}
          />
        )}
      </View>
    </AsyncBoundary>
  );
};
