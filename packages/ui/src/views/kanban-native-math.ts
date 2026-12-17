import { animationConfig } from '@repo/theme';
import type { FlashListRef } from '@shopify/flash-list';
import type { TamaguiElement, TransitionProp } from 'tamagui';

import { isString } from './guards';
import {
  AUTO_SCROLL_EDGE_PX,
  AUTO_SCROLL_MAX_SPEED,
  autoScrollVelocity,
  gapPosition,
  siblingOffset,
  uniformInsertionIndex,
} from './kanban-dnd';
import type { KanbanDropTarget } from './kanban-dnd';

/** Pixels of finger travel before a hold is treated as a scroll. */
const DRAG_THRESHOLD_PX = 4;
const GHOST_OPACITY = 0.4;
const COLUMN_HIT_HEADER_PX = 40;

export interface Point {
  x: number;
  y: number;
}

export interface Rect extends Point {
  width: number;
  height: number;
}

export interface NativeColumnHandle<T> {
  /** List container node for measureInWindow hit testing. */
  node: TamaguiElement | null;
  list: FlashListRef<T> | null;
  scrollOffset: number;
  layout: Rect | null;
}

export interface NativeDragSession<T> {
  item: T;
  itemLabel: string;
  sourceColumnId: string;
  sourceIndex: number;
  /** Uniform slot size (estimateSize) — FlashList has no per-item measurements. */
  size: number;
  target: KanbanDropTarget;
  settling?: boolean;
}

/** The press that may become a drag: a long hold lifts, early movement means scroll. */
export interface CardGesture<T> {
  item: T;
  columnId: string;
  index: number;
  startX: number;
  startY: number;
  lifted: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

// ── Card slot state ─────────────────────────────────────────

export interface CardSlot {
  offset: number;
  ghost: boolean;
  hidden: boolean;
}

const RESTING_SLOT: CardSlot = { offset: 0, ghost: false, hidden: false };
const HIDDEN_SLOT: CardSlot = { offset: 0, ghost: false, hidden: true };

export interface CardSlotInput<T> {
  index: number;
  drag: NativeDragSession<T> | null;
  isSource: boolean;
  gapIndex: number | null;
  gapY: number | null;
}

/** Displacement, ghost outline and hidden state of one card while a drag is in flight. */
export const cardSlot = <T>({ index, drag, isSource, gapIndex, gapY }: CardSlotInput<T>): CardSlot => {
  if (!drag) {
    return RESTING_SLOT;
  }
  const isDragged = isSource && index === drag.sourceIndex;
  if (drag.settling === true) {
    // The ghost overlay is the dragged card's visual while it settles.
    return isDragged ? HIDDEN_SLOT : RESTING_SLOT;
  }
  if (!isDragged) {
    const sourceIndex = isSource ? drag.sourceIndex : null;
    return { ...RESTING_SLOT, offset: siblingOffset({ index, sourceIndex, gapIndex, size: drag.size }) };
  }
  if (gapIndex === null || gapY === null) {
    return HIDDEN_SLOT;
  }
  return { offset: gapY - index * drag.size, ghost: true, hidden: false };
};

export const cardOpacity = ({ hidden, ghost }: Pick<CardSlot, 'hidden' | 'ghost'>): number => {
  if (hidden) {
    return 0;
  }
  return ghost ? GHOST_OPACITY : 1;
};

/** The column's insertion gap while a live drag targets it, otherwise null. */
export const targetGapIndex = <T>(drag: NativeDragSession<T> | null, columnId: string): number | null =>
  drag && drag.settling !== true && drag.target.columnId === columnId ? drag.target.index : null;

/** The drag session when its insertion gap is open in a column other than the source's. */
export const openGapDrag = <T>(
  drag: NativeDragSession<T> | null,
  gapIndex: number | null,
  isSource: boolean,
): NativeDragSession<T> | null => {
  if (drag === null || drag.settling === true || gapIndex === null) {
    return null;
  }
  return isSource ? null : drag;
};

/** Window-space-free Y of the open gap inside one column's uniform slots. */
export const columnGapY = <T>(
  drag: NativeDragSession<T> | null,
  gapIndex: number | null,
  isSource: boolean,
  itemCount: number,
): number | null =>
  gapIndex !== null && drag
    ? gapPosition({
        gapIndex,
        sourceIndex: isSource ? drag.sourceIndex : null,
        count: itemCount,
        size: drag.size,
        totalSize: itemCount * drag.size,
        getStart: (index) => index * drag.size,
      })
    : null;

// ── Drag session ────────────────────────────────────────────

/** The session with a new drop target; unchanged while settling or when the target did not move. */
export const withTarget = <T>(
  prev: NativeDragSession<T> | null,
  target: KanbanDropTarget,
): NativeDragSession<T> | null => {
  if (prev === null || prev.settling === true) {
    return prev;
  }
  const unchanged = prev.target.columnId === target.columnId && prev.target.index === target.index;
  return unchanged ? prev : { ...prev, target };
};

/** The settling copy of a session: aimed at its drop target when committing, back at its origin otherwise. */
export const settleSession = <T>(session: NativeDragSession<T>, canCommit: boolean): NativeDragSession<T> =>
  canCommit
    ? { ...session, settling: true }
    : { ...session, settling: true, target: { columnId: session.sourceColumnId, index: session.sourceIndex } };

/** The session created when a long press lifts a card. */
export const liftSession = <T>(gesture: CardGesture<T>, itemLabel: string, size: number): NativeDragSession<T> => ({
  item: gesture.item,
  itemLabel,
  sourceColumnId: gesture.columnId,
  sourceIndex: gesture.index,
  size,
  target: { columnId: gesture.columnId, index: gesture.index },
});

export type GestureMove = 'drag' | 'scroll' | 'wait';

/** What a finger move means: a lifted card drags, early travel is a scroll, otherwise keep holding. */
export const gestureMove = (
  gesture: Pick<CardGesture<unknown>, 'lifted' | 'startX' | 'startY'>,
  pageX: number,
  pageY: number,
): GestureMove => {
  if (gesture.lifted) {
    return 'drag';
  }
  return Math.hypot(pageX - gesture.startX, pageY - gesture.startY) >= DRAG_THRESHOLD_PX ? 'scroll' : 'wait';
};

/** Ghost origin that centres the card on the finger, relative to the board container. */
export const ghostPosition = (finger: Point, containerOffset: Point, columnWidth: number, size: number): Point => ({
  x: finger.x - containerOffset.x - columnWidth / 2,
  y: finger.y - containerOffset.y - size / 2,
});

// ── Geometry ────────────────────────────────────────────────

/** Whether a window-space point falls in a column (with a small allowance above it for the header). */
export const withinColumnBounds = (layout: Rect, x: number, y: number): boolean =>
  x >= layout.x &&
  x <= layout.x + layout.width &&
  y >= layout.y - COLUMN_HIT_HEADER_PX &&
  y <= layout.y + layout.height;

export interface ColumnProbe {
  columnId: string;
  layout: Rect | null;
  scrollOffset: number;
  itemCount: number;
}

/** Window-space pointer → drop target. Falls back to the origin slot so drops outside cancel. */
export const nativeDropTarget = (
  probes: Iterable<ColumnProbe>,
  pageX: number,
  pageY: number,
  session: Pick<NativeDragSession<unknown>, 'sourceColumnId' | 'sourceIndex' | 'size'>,
): KanbanDropTarget => {
  for (const { columnId, layout, scrollOffset, itemCount } of probes) {
    if (layout !== null && withinColumnBounds(layout, pageX, pageY)) {
      const localY = pageY - layout.y + scrollOffset;
      const remaining = itemCount - (columnId === session.sourceColumnId ? 1 : 0);
      return { columnId, index: uniformInsertionIndex(localY, session.size, Math.max(remaining, 0)) };
    }
  }
  return { columnId: session.sourceColumnId, index: session.sourceIndex };
};

/** Container-relative position of a session's target gap slot, or null before the column is measured. */
export const gapOrigin = (
  session: Pick<NativeDragSession<unknown>, 'sourceColumnId' | 'sourceIndex' | 'size' | 'target'>,
  layout: Rect | null,
  scrollOffset: number,
  itemCount: number,
  containerOffset: Point,
): Point | null => {
  if (layout === null) {
    return null;
  }
  const gapY = gapPosition({
    gapIndex: session.target.index,
    sourceIndex: session.target.columnId === session.sourceColumnId ? session.sourceIndex : null,
    count: itemCount,
    size: session.size,
    totalSize: itemCount * session.size,
    getStart: (index) => index * session.size,
  });
  return {
    x: layout.x - containerOffset.x,
    y: layout.y - containerOffset.y + gapY - scrollOffset,
  };
};

/** Auto-scroll velocity for a pointer near the edges of a span that starts at `start`. */
export const edgeVelocity = (start: number, length: number, pos: number): number =>
  autoScrollVelocity({
    pos,
    start,
    end: start + length,
    edge: AUTO_SCROLL_EDGE_PX,
    maxSpeed: AUTO_SCROLL_MAX_SPEED,
  });

export const nextScrollOffset = (current: number, velocity: number): number => Math.max(current + velocity, 0);

// ── Spring vocabulary ───────────────────────────────────────

export type SpringToken = keyof typeof animationConfig;

const isSpringToken = <V>(value: V): value is V & SpringToken => isString(value) && value in animationConfig;

/** The spring vocabulary entry for a transition knob; `null` when animation is off. */
export const resolveSpringToken = (transition: TransitionProp | undefined): SpringToken | null => {
  if (isSpringToken(transition)) {
    return transition;
  }
  return transition !== undefined && transition !== '' ? 'quick' : null;
};

export const springParams = (token: SpringToken) => ({
  damping: animationConfig[token].damping,
  stiffness: animationConfig[token].stiffness,
});

/** Spring parameters plus mass for the settle leap, when the token defines one. */
export const ghostSpringParams = (token: SpringToken) => {
  const config = animationConfig[token];
  return { ...springParams(token), ...('mass' in config ? { mass: config.mass } : undefined) };
};

/** A column list the board can scroll: its window layout, current offset and (once mounted) the list itself. */
export interface ScrollableColumn {
  layout: Rect | null;
  scrollOffset: number;
  list: { scrollToOffset: (params: { offset: number; animated: boolean }) => void } | null;
}

/** Scrolls a column's list near its top/bottom edge; true when it moved. */
export const scrollListAtEdge = (handle: ScrollableColumn | undefined, y: number): boolean => {
  const vy = handle?.layout ? edgeVelocity(handle.layout.y, handle.layout.height, y) : 0;
  if (!handle?.list || vy === 0) {
    return false;
  }
  handle.scrollOffset = nextScrollOffset(handle.scrollOffset, vy);
  handle.list.scrollToOffset({ offset: handle.scrollOffset, animated: false });
  return true;
};

/** Horizontal auto-scroll velocity for the board, 0 until its layout is known. */
export const boardEdgeVelocity = (layout: Pick<Rect, 'x' | 'width'> | null, x: number): number =>
  layout ? edgeVelocity(layout.x, layout.width, x) : 0;

/** What releasing a card does: a tap selects (unless a drop just ended), a lifted card drops, no press does nothing. */
export const releaseAction = (pressed: Pick<CardGesture<unknown>, 'lifted'> | null, tapSuppressed: boolean) => {
  if (!pressed) {
    return 'none';
  }
  if (pressed.lifted) {
    return 'drop';
  }
  return tapSuppressed ? 'none' : 'select';
};

/** Everything one column derives from the active drag: whether it is the source, its open gap and where. */
export const columnDropGeometry = <T>(drag: NativeDragSession<T> | null, columnId: string, itemCount: number) => {
  const isSource = drag?.sourceColumnId === columnId;
  const gapIndex = targetGapIndex(drag, columnId);
  return {
    isSource,
    gapIndex,
    slotDrag: openGapDrag(drag, gapIndex, isSource),
    gapY: columnGapY(drag, gapIndex, isSource, itemCount),
  };
};

/** A drag that is still being carried (not yet settling), which is when siblings tween out of its way. */
export const isLiveDrag = <T>(drag: NativeDragSession<T> | null): boolean => drag !== null && drag.settling !== true;

/** The responder props for a card, or none when dragging is not enabled. */
export const dragPropsFor = <T, P extends object>(
  getProps: ((item: T, columnId: string, index: number) => P) | undefined,
  item: T,
  columnId: string,
  index: number,
): Partial<P> => getProps?.(item, columnId, index) ?? {};

/** The stable `data-kanban-card` identity: the caller's item key, else the column position. */
export const cardDomKey = <T>(
  getItemKey: ((item: T, index: number) => string | number) | undefined,
  columnId: string,
  item: T,
  index: number,
): string => String(getItemKey ? getItemKey(item, index) : `${columnId}-${index}`);

/** Y of the insertion outline within the column viewport: the gap's list position minus how far the list has scrolled. */
export const outlineY = (gapY: number | null, scrollOffset: number): number => (gapY ?? 0) - scrollOffset;
