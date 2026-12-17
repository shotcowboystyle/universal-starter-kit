import { Spinner } from '@repo/forms';
import { hairlineWidth, MIN_PRESS_TARGET, useResolvedKnobs } from '@repo/theme';
import { FlashList } from '@shopify/flash-list';
import type { FlashListRef } from '@shopify/flash-list';
import React, { useCallback } from 'react';
import type { ReactNode } from 'react';
import type { GestureResponderEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { Text, View, YStack } from 'tamagui';
import type { TamaguiElement, TransitionProp } from 'tamagui';

import { componentColors } from '../component-colors';
import { EmptyState } from '../layouts/Page';
import { useTranslation } from '../shared/i18n';
import { Card } from '../surfaces';

import { KanbanColumnHeader } from './kanban-column-header';
import {
  cardDomKey,
  cardOpacity,
  cardSlot,
  columnDropGeometry,
  dragPropsFor,
  isLiveDrag,
  outlineY,
} from './kanban-native-math';
import type { NativeColumnHandle, NativeDragSession } from './kanban-native-math';
import type { KanbanColumn } from './kanban-shared';

/** Responder-system handlers a draggable card spreads onto its wrapper. */
export interface CardDragProps {
  onStartShouldSetResponder?: () => boolean;
  onMoveShouldSetResponder?: () => boolean;
  onResponderTerminationRequest?: () => boolean;
  onResponderGrant?: (event: GestureResponderEvent) => void;
  onResponderMove?: (event: GestureResponderEvent) => void;
  onResponderRelease?: () => void;
  onResponderTerminate?: () => void;
}

/** Pass the responder handlers through a JSX spread: Tamagui's View prop type omits them, the host view accepts them. */
const cardDragSpread = (props: CardDragProps): object => props;

export interface KanbanColumnViewProps<T> {
  kanbanId: string;
  column: KanbanColumn<T>;
  columnIndex: number;
  renderCard: (item: T) => React.ReactNode;
  columnWidth: number;
  minColumnHeight: number;
  estimateSize: number;
  overscan: number;
  emptyColumnMessage: string;
  onLoadMore?: () => void;
  getItemKey?: (item: T, index: number) => string | number;
  hasMore?: boolean;
  isLoading?: boolean;
  onCardSelect?: (item: T, columnId: string) => void;
  renderColumnActions?: (column: KanbanColumn<T>) => ReactNode;
  getCardDragProps?: (item: T, columnId: string, index: number) => CardDragProps;
  handle: NativeColumnHandle<T>;
  drag: NativeDragSession<T> | null;
  scrollEnabled: boolean;
}

/** Dashed outline for a ghosted (dragged) card's own slot. */
const ghostSurface = (ghost: boolean) =>
  ghost
    ? {
        borderWidth: hairlineWidth,
        borderColor: componentColors.interactive.border,
        borderStyle: 'dashed' as const,
      }
    : undefined;

interface CardSlotViewProps<T> {
  item: T;
  index: number;
  kanbanId: string;
  column: KanbanColumn<T>;
  columnIndex: number;
  drag: NativeDragSession<T> | null;
  isSource: boolean;
  gapIndex: number | null;
  gapY: number | null;
  renderCard: (item: T) => React.ReactNode;
  getItemKey?: (item: T, index: number) => string | number;
  onCardSelect?: (item: T, columnId: string) => void;
  getCardDragProps?: (item: T, columnId: string, index: number) => CardDragProps;
}

/** One card: displacement, ghost / hidden state and press routing derive from the same drag values. */
const CardSlotView = <T,>(props: CardSlotViewProps<T>) => {
  const { item, index, kanbanId, column, columnIndex, drag, getItemKey, onCardSelect, getCardDragProps } = props;
  const { knobProps } = useResolvedKnobs();
  const slot = cardSlot({ ...props });
  const dragProps = dragPropsFor(getCardDragProps, item, column.id, index);
  return (
    <View
      padding="$1"
      y={slot.offset}
      transition={isLiveDrag(drag) ? knobProps.transition : undefined}
      opacity={cardOpacity(slot)}
      {...cardDragSpread(dragProps)}>
      <Card
        id={`${kanbanId}-col-${columnIndex}-card-${index}`}
        elevation={knobProps.elevation}
        minHeight={MIN_PRESS_TARGET}
        {...ghostSurface(slot.ghost)}
        hoverStyle={{ backgroundColor: componentColors.interactive.background }}
        pressStyle={{ scale: 0.98 }}
        overflow="hidden"
        data-kanban-card={cardDomKey(getItemKey, column.id, item, index)}
        // With drag enabled the responders own the tap (handled on release).
        onPress={getCardDragProps ? undefined : () => onCardSelect?.(item, column.id)}>
        {props.renderCard(item)}
      </Card>
    </View>
  );
};

/** Spinner row shown while the next page loads. */
const LoadingFooter = () => {
  const { knobProps } = useResolvedKnobs();
  return (
    <YStack
      {...knobProps.panelPadding}
      alignItems="center">
      <Spinner size="small" />
    </YStack>
  );
};

interface LoadMoreOptions {
  onLoadMore?: (() => void) | undefined;
  hasMore?: boolean | undefined;
  isLoading?: boolean | undefined;
}

/** End-reached callback that only fires when there is more to load and nothing loading. */
const useLoadMore = ({ onLoadMore, hasMore = false, isLoading = false }: LoadMoreOptions) =>
  useCallback(() => {
    if (onLoadMore && hasMore && !isLoading) {
      onLoadMore();
    }
  }, [onLoadMore, hasMore, isLoading]);

interface ColumnCardsProps<T> extends KanbanColumnViewProps<T> {
  isSource: boolean;
  gapIndex: number | null;
  gapY: number | null;
}

const ColumnCards = <T,>(props: ColumnCardsProps<T>) => {
  const { column, kanbanId, columnIndex, estimateSize, overscan, scrollEnabled, handle, drag, getItemKey, isLoading } =
    props;
  const handleEndReached = useLoadMore({ onLoadMore: props.onLoadMore, hasMore: props.hasMore, isLoading });
  return (
    <FlashList
      keyboardShouldPersistTaps="handled"
      ref={(list: FlashListRef<T> | null) => {
        // oxlint-disable-next-line react/immutability -- the handle is the board's per-column geometry registry; the ref callback records the mounted list on it
        handle.list = list;
      }}
      data={column.items}
      extraData={drag}
      drawDistance={estimateSize * overscan}
      onEndReached={handleEndReached}
      onEndReachedThreshold={0.5}
      scrollEnabled={scrollEnabled}
      onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
        // oxlint-disable-next-line react/immutability -- the handle is the board's per-column geometry registry; scroll events keep its offset current
        handle.scrollOffset = e.nativeEvent.contentOffset.y;
      }}
      scrollEventThrottle={64}
      keyExtractor={(item, index) =>
        getItemKey ? String(getItemKey(item, index)) : `${kanbanId}-col-${columnIndex}-card-${index}`
      }
      renderItem={({ item, index }) => (
        <CardSlotView
          {...props}
          item={item}
          index={index}
        />
      )}
      ListFooterComponent={isLoading ? <LoadingFooter /> : null}
    />
  );
};

interface SlotOutlineProps {
  height: number;
  y: number;
  empty: boolean;
  transition: TransitionProp | undefined;
}

/** Insertion slot outline for cross-column targets and empty columns. */
const SlotOutline = ({ height, y, empty, transition }: SlotOutlineProps) => {
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  return (
    <View
      position="absolute"
      top={0}
      left={0}
      right={0}
      y={y}
      height={height}
      padding="$1"
      pointerEvents="none"
      transition={transition}>
      <View
        flex={1}
        {...knobProps.borderRadius}
        borderStyle="dashed"
        borderColor={componentColors.interactive.border}
        backgroundColor={componentColors.interactive.background}
        opacity={0.8}
        alignItems="center"
        justifyContent="center">
        {empty && (
          <Text
            color={knobProps.textAccentColor}
            {...knobProps.label}>
            {t('Drop here')}
          </Text>
        )}
      </View>
    </View>
  );
};

interface ColumnBodyProps<T> extends ColumnCardsProps<T> {
  slotDrag: NativeDragSession<T> | null;
}

/** Cards container — always rendered so empty columns stay drop targets. */
const ColumnBody = <T,>(props: ColumnBodyProps<T>) => {
  const { column, minColumnHeight, emptyColumnMessage, handle, gapIndex, gapY, slotDrag } = props;
  const { knobProps } = useResolvedKnobs();
  const isEmpty = column.items.length === 0;
  return (
    <View
      style={{ flex: 1, minHeight: minColumnHeight - 60 }}
      position="relative"
      ref={(node: TamaguiElement | null) => {
        // oxlint-disable-next-line react/immutability -- the handle is the board's per-column geometry registry; the ref callback records the mounted node on it
        handle.node = node;
      }}>
      {isEmpty ? (
        gapIndex === null && (
          <EmptyState
            compact
            title={emptyColumnMessage}
            opacity={0.5}
            flex={1}
          />
        )
      ) : (
        <ColumnCards {...props} />
      )}

      {slotDrag && (
        <SlotOutline
          height={slotDrag.size}
          y={outlineY(gapY, handle.scrollOffset)}
          empty={isEmpty}
          transition={knobProps.transition}
        />
      )}
    </View>
  );
};

export const KanbanColumnView = <T,>(props: KanbanColumnViewProps<T>) => {
  const { column, columnWidth, minColumnHeight, renderColumnActions, drag } = props;
  const { knobProps } = useResolvedKnobs();
  const { isSource, gapIndex, slotDrag, gapY } = columnDropGeometry(drag, column.id, column.items.length);

  return (
    <YStack
      width={columnWidth}
      minHeight={minColumnHeight}
      flexShrink={0}
      overflow="hidden"
      transition={knobProps.transition}
      {...knobProps.borderRadius}
      {...knobProps.containerRadius}
      {...knobProps.panelPadding}
      backgroundColor={gapIndex === null ? 'transparent' : componentColors.interactive.background}
      data-kanban-column={column.id}>
      <KanbanColumnHeader
        column={column}
        renderColumnActions={renderColumnActions}
      />

      <ColumnBody
        {...props}
        isSource={isSource}
        gapIndex={gapIndex}
        gapY={gapY}
        slotDrag={slotDrag}
      />
    </YStack>
  );
};
