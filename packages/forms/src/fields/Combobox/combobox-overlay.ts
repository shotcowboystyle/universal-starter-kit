/** Smallest height the open panel is ever given. */
export const MIN_PANEL_HEIGHT = 120;

export type GrowConstraint = 'no-up' | 'no-down' | null;

export interface PanelBox {
  top: number;
  height: number;
}

interface TriggerEdges {
  triggerTop: number;
  triggerBottom: number;
}

interface BoxInput extends TriggerEdges {
  viewportHeight: number;
  contentHeight: number;
  isDropup: boolean;
  /** A single-value panel covers its trigger; a multi-select one attaches flush below it. */
  coversTrigger: boolean;
  padding: number;
}

const clampHeight = (contentHeight: number, available: number): number =>
  Math.max(MIN_PANEL_HEIGHT, Math.min(contentHeight, available));

/** First placement after opening: hang from the trigger's near edge (covering) or far edge (attaching). */
export const initialBox = ({
  triggerTop,
  triggerBottom,
  viewportHeight,
  contentHeight,
  isDropup,
  coversTrigger,
  padding,
}: BoxInput): PanelBox => {
  if (!isDropup) {
    const top = coversTrigger ? triggerTop : triggerBottom;
    return { top, height: clampHeight(contentHeight, viewportHeight - top - padding) };
  }
  const anchor = coversTrigger ? triggerBottom : triggerTop;
  const top = anchor - Math.min(contentHeight, anchor - padding);
  return { top, height: clampHeight(contentHeight, anchor - top) };
};

interface WheelInput extends BoxInput {
  searchTop: number;
  currentHeight: number;
  constraint: GrowConstraint;
}

/** Growth while scrolling past the panel's edge, kept near the trigger rather than jumping across the viewport. */
export const wheelBox = ({
  triggerTop,
  triggerBottom,
  viewportHeight,
  contentHeight,
  isDropup,
  coversTrigger,
  padding,
  searchTop,
  currentHeight,
  constraint,
}: WheelInput): PanelBox => {
  let top = searchTop;
  let grown = currentHeight;
  if (constraint !== 'no-down') {
    grown += Math.max(0, viewportHeight - padding - (top + currentHeight));
  }
  if (constraint !== 'no-up') {
    const canGrowUp = Math.max(0, top - padding);
    top -= canGrowUp;
    grown += canGrowUp;
  }
  const height = clampHeight(Math.min(grown, contentHeight), viewportHeight - top - padding);
  if (!isDropup) {
    // A non-covering (multi-select) panel may not grow upward at all: that would swallow the chips.
    return { top: coversTrigger ? Math.min(top, triggerTop) : triggerBottom, height };
  }
  const floor = coversTrigger ? triggerBottom : triggerTop;
  return { top: top + height < floor ? floor - height : top, height };
};

interface FilterInput extends BoxInput {
  searchTop: number;
  /** The query has text, so a drop-up may extend past the trigger's bottom edge. */
  typed: boolean;
}

/** Re-measure after the list changed: keep the top, resize to the new content. */
export const filterBox = ({
  triggerBottom,
  viewportHeight,
  contentHeight,
  isDropup,
  padding,
  searchTop,
  typed,
}: FilterInput): PanelBox => {
  const available = !typed && isDropup ? triggerBottom - searchTop : viewportHeight - searchTop - padding;
  return { top: searchTop, height: clampHeight(contentHeight, available) };
};

export interface PlacementInput extends BoxInput {
  source: 'filter' | 'wheel' | 'init';
  /** Where the panel last hung from; null before the first placement of an open. */
  searchTop: number | null;
  currentHeight: number;
  constraint: GrowConstraint;
  typed: boolean;
}

export type PlacementKind = 'initial' | 'wheel' | 'filter';

export interface Placement extends PanelBox {
  kind: PlacementKind;
}

/** Chooses the first placement, a wheel growth, or a re-measure, depending on what the panel already did. */
export const placePanel = (input: PlacementInput): Placement => {
  const { searchTop, source } = input;
  if (searchTop === null) {
    return { kind: 'initial', ...initialBox(input) };
  }
  if (source === 'wheel') {
    return { kind: 'wheel', ...wheelBox({ ...input, searchTop }) };
  }
  return { kind: 'filter', ...filterBox({ ...input, searchTop }) };
};

interface Edges {
  top: number;
  bottom: number;
}

export interface ScrollAdjustment {
  direction: 'up' | 'down';
  /** Signed distance to add to the container's scrollTop. */
  delta: number;
}

/** How far to scroll so `item` clears the arrow gradients at both ends of `container`; null when already clear. */
export const scrollAdjustment = (container: Edges, item: Edges, buffer: number): ScrollAdjustment | null => {
  const bottomEdge = container.bottom - buffer;
  const topEdge = container.top + buffer;
  if (item.bottom > bottomEdge) {
    return { direction: 'down', delta: item.bottom - bottomEdge };
  }
  if (item.top < topEdge) {
    return { direction: 'up', delta: item.top - topEdge };
  }
  return null;
};
