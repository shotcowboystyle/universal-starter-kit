import { Spinner } from '@repo/forms';
import { flattenStateStyles } from '@repo/forms/shared/flat-states';
import { elevationShadow, MIN_PRESS_TARGET, useResolvedKnobs } from '@repo/theme';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { VirtualItem, Virtualizer } from '@tanstack/react-virtual';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, Text, View, YStack } from 'tamagui';
import type { TamaguiElement, TransitionProp } from 'tamagui';

import { componentColors } from '../component-colors';
import { EmptyState } from '../layouts/Page';
import { useTranslation } from '../shared/i18n';
import { Card } from '../surfaces';

import { isDomElement, useDomRefCallback, webOnlyProps } from './dom-interop';
import { KanbanColumnHeader } from './kanban-column-header';
import { cardStateProps, liftStyle, resolveOverlayPos, shouldLoadMore } from './kanban-column-math';
import type { Point } from './kanban-column-math';
import { gapPosition, siblingOffset } from './kanban-dnd';
import type { KanbanDropTarget, RenderedCardMeasurement } from './kanban-dnd';
import type { KanbanColumn } from './kanban-shared';

/** Inset between the virtualized slot and the card chrome (wrapper padding). */
export const CARD_INSET_PX = 4;

export interface ColumnHandle {
  scrollEl: HTMLElement | null;
  getVirtualState: () => {
    items: RenderedCardMeasurement[];
    totalSize: number;
    count: number;
  };
  scrollToIndex: (index: number) => void;
}

/** Shared render context handed to each column while a drag is active. */
export interface KanbanDragRenderContext {
  sourceColumnId: string;
  sourceIndex: number;
  size: number;
  target: KanbanDropTarget;
  keyboard: boolean;
}

export interface OverlayApi {
  setPointer: (x: number, y: number) => void;
}

const GHOST_OPACITY = 0.4;

const cardOpacity = (hidden: boolean, ghost: boolean): number => {
  if (hidden) {
    return 0;
  }
  return ghost ? GHOST_OPACITY : 1;
};

// ── Slot placement ────────────────────────────────────────────

interface SlotPlacement {
  y: number;
  ghost: boolean;
  hidden: boolean;
}

interface PlacementInput {
  index: number;
  start: number;
  drag: KanbanDragRenderContext | null;
  isSource: boolean;
  gapIndex: number | null;
  gapY: number | null;
}

/** The dragged origin card: a moving silhouette in its own column, or closed away once the target left it. */
const draggedPlacement = (start: number, gapIndex: number | null, gapY: number | null): SlotPlacement => {
  if (gapIndex != null && gapY != null) {
    // In-column silhouette: the origin card *is* the moving gap.
    return { y: gapY, ghost: true, hidden: false };
  }
  // Target moved to another column — the origin gap closes.
  return { y: start, ghost: false, hidden: true };
};

/** Where one card sits while a drag is active: siblings make room for the gap, the origin card becomes the gap. */
const slotPlacement = ({ index, start, drag, isSource, gapIndex, gapY }: PlacementInput): SlotPlacement => {
  if (!drag) {
    return { y: start, ghost: false, hidden: false };
  }
  const sourceIndex = isSource ? drag.sourceIndex : null;
  if (sourceIndex === index) {
    return draggedPlacement(start, gapIndex, gapY);
  }
  const offset = siblingOffset({ index, sourceIndex, gapIndex, size: drag.size }) || 0;
  return { y: start + offset, ghost: false, hidden: false };
};

// ── Column hooks ──────────────────────────────────────────────

interface LeavingCard<T> {
  key: string | number;
  item: T;
  y: number;
  size: number;
}

interface CardBookkeeping<T> {
  seenKeysRef: React.RefObject<Set<string | number>>;
  lastRenderedRef: React.RefObject<Map<string | number, { item: T; y: number; size: number }>>;
  leaving: LeavingCard<T>[];
}

/**
 * Exit layer: cards removed from the data get a paired fade-out at their
 * last known slot (enter/exit pairing). Scroll-driven unmounts are
 * not data removals and are skipped. Also remembers which keys were seen so
 * enter animations play only for keys never seen on this board instance —
 * virtualization remounts on scroll must not replay them (Axiom 4).
 */
const useCardBookkeeping = <T,>(
  items: T[],
  getItemKey: ((item: T, index: number) => string | number) | undefined,
  settlingKey: string | number | undefined,
): CardBookkeeping<T> => {
  const seenKeysRef = useRef(new Set<string | number>());
  const lastRenderedRef = useRef(new Map<string | number, { item: T; y: number; size: number }>());
  const prevKeysRef = useRef<Set<string | number> | null>(null);
  const [leaving, setLeaving] = useState<LeavingCard<T>[]>([]);

  const currentKeys = useMemo(() => {
    const keys = new Set<string | number>();
    for (const [index, item] of items.entries()) {
      keys.add(getItemKey ? getItemKey(item, index) : index);
    }
    return keys;
  }, [items, getItemKey]);

  useEffect(() => {
    const prev = prevKeysRef.current;
    prevKeysRef.current = currentKeys;
    if (!prev || !getItemKey) {
      return;
    }
    const gone: LeavingCard<T>[] = [];
    for (const key of prev) {
      if (currentKeys.has(key) || key === settlingKey) {
        continue;
      }
      const snapshot = lastRenderedRef.current.get(key);
      if (snapshot) {
        gone.push({ key, ...snapshot });
      }
    }
    if (gone.length > 0) {
      // oxlint-disable-next-line react/set-state-in-effect -- a data removal is only detectable against the previous keys, which exist after the commit; the exit layer must start from the removed card's last slot
      setLeaving((existing) => {
        const seen = new Set(existing.map((l) => l.key));
        return [...existing, ...gone.filter((g) => !seen.has(g.key))];
      });
    }
  }, [currentKeys, getItemKey, settlingKey]);

  useEffect(() => {
    let raf: number | undefined;
    if (leaving.length > 0) {
      raf = requestAnimationFrame(() => {
        setLeaving([]);
      });
    }
    return () => {
      if (raf !== undefined) {
        cancelAnimationFrame(raf);
      }
    };
  }, [leaving]);

  return { seenKeysRef, lastRenderedRef, leaving };
};

/**
 * FLIP readiness gate: first paint (and the virtualizer's initial
 * measurement corrections) must not wiggle into place (Axiom 4 mount rule).
 */
const useFlipReady = () => {
  const [flipReady, setFlipReady] = useState(false);
  useEffect(() => {
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setFlipReady(true);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, []);
  return flipReady;
};

/** Detect scroll near the bottom of the column for infinite scroll. */
const useLoadMoreOnScroll = ({
  parentRef,
  estimateSize,
  hasMore,
  isLoading,
  onLoadMore,
}: {
  parentRef: React.RefObject<HTMLElement | null>;
  estimateSize: number;
  hasMore: boolean | undefined;
  isLoading: boolean | undefined;
  onLoadMore: (() => void) | undefined;
}) => {
  const handleScroll = useCallback(() => {
    if (onLoadMore && shouldLoadMore(parentRef.current, { estimateSize, hasMore, isLoading })) {
      onLoadMore();
    }
  }, [parentRef, onLoadMore, hasMore, isLoading, estimateSize]);

  useEffect(() => {
    const el = parentRef.current;
    // oxlint-disable-next-line github/prefer-observers -- reads scroll offsets for the load-more threshold; an IntersectionObserver would not report distance to the end
    el?.addEventListener('scroll', handleScroll);
    return () => {
      el?.removeEventListener('scroll', handleScroll);
    };
  }, [handleScroll, parentRef]);
};

interface ColumnVirtualizerOptions<T> {
  column: KanbanColumn<T>;
  getItemKey: ((item: T, index: number) => string | number) | undefined;
  estimateSize: number;
  overscan: number;
  isActiveColumn: boolean;
  focusedCardIndex: number;
  registerColumn: (id: string, handle: ColumnHandle | null) => void;
}

/** The column's virtualizer, its scroll node, geometry registration for the board and scroll-to-focused-card. */
const useColumnVirtualizer = <T,>({
  column,
  getItemKey,
  estimateSize,
  overscan,
  isActiveColumn,
  focusedCardIndex,
  registerColumn,
}: ColumnVirtualizerOptions<T>) => {
  const parentRef = useRef<HTMLElement | null>(null);
  const parentViewRef = useDomRefCallback(parentRef);

  // oxlint-disable-next-line react/incompatible-library -- TanStack Virtual's instance is stable and read fresh each render; no memoized child depends on its identity-unstable getters
  const virtualizer: Virtualizer<HTMLElement, Element> = useVirtualizer({
    count: column.items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateSize,
    overscan,
    ...(getItemKey && {
      getItemKey: (index: number) => getItemKey(column.items[index], index),
    }),
  });

  const measureCard = useCallback(
    (node: TamaguiElement | null) => {
      virtualizer.measureElement(isDomElement(node) ? node : null);
    },
    [virtualizer],
  );

  // Register geometry accessors for hit-testing / auto-scroll / settle math.
  useEffect(() => {
    // oxlint-disable-next-line react-doctor/no-pass-live-state-to-parent -- the board needs the column's live geometry accessors for hit-testing, auto-scroll and settle math
    registerColumn(column.id, {
      scrollEl: parentRef.current,
      getVirtualState: () => ({
        items: virtualizer.getVirtualItems().map((v) => ({ index: v.index, start: v.start, size: v.size })),
        totalSize: virtualizer.getTotalSize(),
        count: column.items.length,
      }),
      scrollToIndex: (index: number) => {
        if (column.items.length > 0) {
          virtualizer.scrollToIndex(Math.min(index, column.items.length - 1), { align: 'auto' });
        }
      },
    });
    return () => {
      registerColumn(column.id, null);
    };
  }, [registerColumn, column.id, column.items.length, virtualizer]);

  // Scroll to focused card within active column
  useEffect(() => {
    if (isActiveColumn && focusedCardIndex >= 0 && focusedCardIndex < column.items.length) {
      virtualizer.scrollToIndex(focusedCardIndex, { align: 'auto' });
    }
  }, [isActiveColumn, focusedCardIndex, column.items.length, virtualizer]);

  return { parentRef, parentViewRef, virtualizer, measureCard };
};

// ── Column view ───────────────────────────────────────────────

export interface KanbanColumnViewProps<T> {
  kanbanId: string;
  column: KanbanColumn<T>;
  columnIndex: number;
  focusedColumnIndex: number;
  focusedCardIndex: number;
  renderCard: (item: T) => React.ReactNode;
  columnWidth: number;
  minColumnHeight: number;
  estimateSize: number;
  overscan: number;
  emptyColumnMessage: string;
  onCardSelect?: (item: T, columnId: string) => void;
  onCardPointerDown?: (item: T, columnId: string, index: number, e: React.PointerEvent<HTMLElement>) => void;
  suppressClickRef: React.RefObject<boolean>;
  registerColumn: (id: string, handle: ColumnHandle | null) => void;
  drag: KanbanDragRenderContext | null;
  settlingKey?: string | number;
  renderColumnActions?: (column: KanbanColumn<T>) => ReactNode;
  onLoadMore?: () => void;
  getItemKey?: (item: T, index: number) => string | number;
  hasMore?: boolean;
  isLoading?: boolean;
  onCardFocus?: (columnIndex: number, cardIndex: number) => void;
}

interface CardSlotProps<T> {
  props: KanbanColumnViewProps<T>;
  item: T;
  index: number;
  itemKey: string | number;
  placement: SlotPlacement;
  isFocused: boolean;
  isNew: boolean;
  wrapperTransition: TransitionProp | undefined;
  measureCard: (node: TamaguiElement | null) => void;
}

/** One virtualized card slot: the absolutely positioned wrapper and the card chrome with its drag wiring. */
const KanbanCardSlot = <T,>(slot: CardSlotProps<T>) => {
  const { props, item, index, itemKey, placement, isFocused, isNew, wrapperTransition, measureCard } = slot;
  const { knobProps } = useResolvedKnobs();
  const { kanbanId, column, columnIndex, renderCard, onCardSelect, onCardPointerDown, suppressClickRef, onCardFocus } =
    props;
  const { y, ghost, hidden } = placement;
  return (
    <View
      ref={measureCard}
      {...{ 'data-index': index }}
      position="absolute"
      top={0}
      left={0}
      width="100%"
      y={y}
      padding={CARD_INSET_PX}
      transition={wrapperTransition}
      opacity={cardOpacity(hidden, ghost)}
      pointerEvents={hidden ? 'none' : undefined}>
      <Card
        id={`${kanbanId}-col-${columnIndex}-card-${index}`}
        {...elevationShadow(knobProps.elevation)}
        minHeight={MIN_PRESS_TARGET}
        transition={knobProps.transition}
        {...flattenStateStyles({
          ...cardStateProps({ ghost, isFocused, isNew, draggable: onCardPointerDown != null }),
          hoverStyle: { backgroundColor: componentColors.interactive.background },
        })}
        scale={isNew ? 'enter:0.97 press:0.98' : 'press:0.98'}
        overflow="hidden"
        {...(onCardPointerDown &&
          webOnlyProps({
            onPointerDown: (e) => {
              onCardPointerDown(item, column.id, index, e);
            },
          }))}
        data-kanban-card={String(itemKey)}
        onPress={() => {
          onCardFocus?.(columnIndex, index);
          if (suppressClickRef.current) {
            return;
          }
          onCardSelect?.(item, column.id);
        }}>
        {renderCard(item)}
      </Card>
    </View>
  );
};

/** Paired fade-out for cards removed from the data. */
const LeavingCards = <T,>({
  leaving,
  renderCard,
}: {
  leaving: LeavingCard<T>[];
  renderCard: (item: T) => React.ReactNode;
}) => {
  const { knobProps } = useResolvedKnobs();
  return (
    <AnimatePresence>
      {leaving.map((l) => (
        <View
          key={`leaving-${String(l.key)}`}
          position="absolute"
          top={0}
          left={0}
          width="100%"
          y={l.y}
          padding={CARD_INSET_PX}
          pointerEvents="none"
          transition={knobProps.transition}
          opacity="exit:0"
          scale="exit:0.97">
          <Card overflow="hidden">{renderCard(l.item)}</Card>
        </View>
      ))}
    </AnimatePresence>
  );
};

/** Insertion slot outline for cross-column targets and empty columns. */
const DropSlot = ({
  columnId,
  size,
  y,
  showLabel,
}: {
  columnId: string;
  size: number;
  y: number;
  showLabel: boolean;
}) => {
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  return (
    <View
      data-kanban-slot={columnId}
      position="absolute"
      top={0}
      left={0}
      width="100%"
      y={y}
      height={size}
      padding={CARD_INSET_PX}
      pointerEvents="none"
      transition={knobProps.transition}
      opacity="enter:0 exit:0">
      <View
        flex={1}
        {...knobProps.borderRadius}
        borderStyle="dashed"
        borderColor={componentColors.interactive.border}
        backgroundColor={componentColors.interactive.background}
        opacity={0.8}
        alignItems="center"
        justifyContent="center">
        {showLabel && (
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

/** The column's drop geometry for the active drag: which gap it opens and where. */
const columnDropState = <T,>(
  props: KanbanColumnViewProps<T>,
  virtualizer: Virtualizer<HTMLElement, Element>,
  estimateSize: number,
) => {
  const { column, drag } = props;
  const isSource = drag?.sourceColumnId === column.id;
  const gapIndex = drag?.target.columnId === column.id ? drag.target.index : null;
  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();
  const getStart = (index: number): number => {
    const found = virtualItems.find((v) => v.index === index);
    return found ? found.start : index * estimateSize;
  };
  const gapY =
    gapIndex != null && drag
      ? gapPosition({
          gapIndex,
          sourceIndex: isSource ? drag.sourceIndex : null,
          count: column.items.length,
          size: drag.size,
          totalSize,
          getStart,
        })
      : null;
  return { isSource, gapIndex, gapY, virtualItems, totalSize };
};

interface SlotContext<T> {
  props: KanbanColumnViewProps<T>;
  drop: ReturnType<typeof columnDropState>;
  isActiveColumn: boolean;
  flipReady: boolean;
  wrapperTransition: TransitionProp | undefined;
  measureCard: (node: TamaguiElement | null) => void;
  bookkeeping: CardBookkeeping<T>;
}

/** Render one virtual item as a slot, recording it for the exit layer and the enter-animation gate. */
const renderColumnSlot = <T,>(ctx: SlotContext<T>, virtualItem: VirtualItem) => {
  const { props, drop, isActiveColumn, flipReady, wrapperTransition, measureCard, bookkeeping } = ctx;
  const { column, drag, getItemKey, settlingKey, focusedCardIndex } = props;
  const { index, start, size, key } = virtualItem;
  const item = column.items[index];
  const itemKey = getItemKey ? getItemKey(item, index) : index;
  const placement = slotPlacement({
    index,
    start,
    drag,
    isSource: drop.isSource,
    gapIndex: drop.gapIndex,
    gapY: drop.gapY,
  });
  if (getItemKey) {
    bookkeeping.lastRenderedRef.current.set(itemKey, { item, y: start, size });
  }
  const isNew = flipReady && getItemKey != null && !bookkeeping.seenKeysRef.current.has(itemKey);
  bookkeeping.seenKeysRef.current.add(itemKey);
  // The overlay is this card's visual while it settles into place.
  const settling = getItemKey != null && settlingKey != null && itemKey === settlingKey;
  return (
    <KanbanCardSlot
      key={key}
      props={props}
      item={item}
      index={index}
      itemKey={itemKey}
      placement={settling ? { ...placement, hidden: true } : placement}
      isFocused={isActiveColumn && focusedCardIndex === index}
      isNew={isNew}
      wrapperTransition={wrapperTransition}
      measureCard={measureCard}
    />
  );
};

interface ColumnBodyProps<T> {
  props: KanbanColumnViewProps<T>;
  drop: ReturnType<typeof columnDropState>;
  parentViewRef: (node: TamaguiElement | null) => void;
  contentHeight: number;
  leaving: LeavingCard<T>[];
  children: ReactNode;
}

/** Cards container: always rendered so empty columns stay drop targets. */
const ColumnBody = <T,>(body: ColumnBodyProps<T>) => {
  const { props, drop, parentViewRef, contentHeight, leaving, children } = body;
  const { column, drag, minColumnHeight, emptyColumnMessage, renderCard } = props;
  const isEmpty = column.items.length === 0;
  const isDropTarget = drop.gapIndex != null;
  return (
    <View
      ref={parentViewRef}
      data-kanban-column-scroll={column.id}
      style={{
        flex: 1,
        overflow: 'auto',
        minHeight: minColumnHeight - 60,
      }}
      pointerEvents={drag ? 'none' : undefined}>
      {isEmpty ? (
        !isDropTarget && (
          <EmptyState
            compact
            title={emptyColumnMessage}
            opacity={0.5}
            flex={1}
          />
        )
      ) : (
        <View
          style={{
            height: contentHeight,
            width: '100%',
            position: 'relative',
          }}>
          {children}
          <LeavingCards
            leaving={leaving}
            renderCard={renderCard}
          />
        </View>
      )}

      <AnimatePresence>
        {drag && isDropTarget && !drop.isSource && (
          <DropSlot
            key="kanban-slot"
            columnId={column.id}
            size={drag.size}
            y={drop.gapY ?? 0}
            showLabel={isEmpty}
          />
        )}
      </AnimatePresence>
    </View>
  );
};

export const KanbanColumnView = <T,>(props: KanbanColumnViewProps<T>) => {
  const { column, columnIndex, focusedColumnIndex, focusedCardIndex, columnWidth, minColumnHeight } = props;
  const { estimateSize, overscan, registerColumn, drag, settlingKey, getItemKey } = props;
  const { knobProps } = useResolvedKnobs();
  const isActiveColumn = columnIndex === focusedColumnIndex;
  const { parentRef, parentViewRef, virtualizer, measureCard } = useColumnVirtualizer({
    column,
    getItemKey,
    estimateSize,
    overscan,
    isActiveColumn,
    focusedCardIndex,
    registerColumn,
  });
  useLoadMoreOnScroll({
    parentRef,
    estimateSize,
    hasMore: props.hasMore,
    isLoading: props.isLoading,
    onLoadMore: props.onLoadMore,
  });
  const flipReady = useFlipReady();
  const bookkeeping = useCardBookkeeping(column.items, getItemKey, settlingKey);

  const drop = columnDropState(props, virtualizer, estimateSize);
  const isDropTarget = drop.gapIndex != null;
  const gapOpensColumn = isDropTarget && !drop.isSource;
  const contentHeight = drop.totalSize + (gapOpensColumn ? (drag?.size ?? 0) : 0);
  // Wrapper transitions: FLIP displacement + data-change jumps tween; raw
  // scrolling measurement corrections and first paint stay instant. During an
  // active drag the transition stays on so displacement tweens even while
  // auto-scroll runs.
  const settledForFlip = flipReady && !virtualizer.isScrolling;
  const wrapperTransition = drag == null && !settledForFlip ? undefined : knobProps.transition;
  const slotContext = { props, drop, isActiveColumn, flipReady, wrapperTransition, measureCard, bookkeeping };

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
      backgroundColor={isDropTarget || isActiveColumn ? componentColors.interactive.background : 'transparent'}
      data-kanban-column={column.id}>
      <KanbanColumnHeader
        column={column}
        renderColumnActions={props.renderColumnActions}
      />

      <ColumnBody
        props={props}
        drop={drop}
        parentViewRef={parentViewRef}
        contentHeight={contentHeight}
        leaving={bookkeeping.leaving}>
        {drop.virtualItems.map((virtualItem) => renderColumnSlot(slotContext, virtualItem))}
      </ColumnBody>

      {props.isLoading && (
        <YStack
          {...knobProps.panelPadding}
          alignItems="center">
          <Spinner size="small" />
        </YStack>
      )}
    </YStack>
  );
};

// ── Drag overlay ──────────────────────────────────────────────

interface KanbanDragOverlayProps {
  phase: 'pointer' | 'keyboard' | 'settling';
  width: number;
  height: number;
  initialPos?: Point;
  keyboardPos?: Point;
  settleTo?: Point;
  transition: TransitionProp | undefined;
  registerApi: (api: OverlayApi) => void;
  children: React.ReactNode;
}

/**
 * Board-level clone of the dragged card. Pointer mode tracks 1:1 with no
 * tween (A-GESTURE); keyboard steps and the drop/cancel settle tween with the
 * animation knob (Axiom 4: leaps tween, carried values track).
 */
export const KanbanDragOverlay = (overlay: KanbanDragOverlayProps) => {
  const { phase, width, height, initialPos, keyboardPos, settleTo, transition, registerApi, children } = overlay;
  const [pointerPos, setPointerPos] = useState<Point | null>(initialPos ?? null);

  useEffect(() => {
    registerApi({
      setPointer: (x: number, y: number) => {
        setPointerPos({ x, y });
      },
    });
  }, [registerApi]);

  const pos = resolveOverlayPos({ phase, settleTo, keyboardPos, pointerPos, initialPos });
  if (!pos) {
    return null;
  }

  return (
    <View
      data-kanban-overlay
      data-kanban-overlay-phase={phase}
      position="absolute"
      top={0}
      left={0}
      x={pos.x}
      y={pos.y}
      width={width}
      height={height}
      pointerEvents="none"
      zIndex={1000}
      // 1:1 while the pointer carries the card; tween only for the discrete
      // keyboard steps and the settle leap.
      transition={phase === 'pointer' ? 'none' : transition}>
      <View
        transition={transition}
        {...liftStyle(phase !== 'settling')}
        // Mounts flat, then tweens up to the lift.
        scale={`${liftStyle(phase !== 'settling').scale} enter:1`}
        rotate={`${liftStyle(phase !== 'settling').rotate} enter:0deg`}
        overflow="hidden"
        height="100%">
        <Card
          height="100%"
          overflow="hidden">
          {children}
        </Card>
      </View>
    </View>
  );
};
