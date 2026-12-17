import { verticalBorderHeight } from '../vertical-border-height';

import { placePanel } from './combobox-overlay';
import type { GrowConstraint, Placement } from './combobox-overlay';

/** Viewport margin kept free on the right of the panel. */
const VIEWPORT_SIDE_MARGIN = 20;

interface PinnedBox {
  top: number;
  maxHeight: number;
}

/** Refs the open panel keeps between placements. */
export interface OverlayState {
  overlayStyle: { current: PinnedBox | null };
  searchTop: { current: number | null };
  growConstraint: { current: GrowConstraint };
}

export interface PlaceOverlayInput {
  source: 'filter' | 'wheel' | 'init';
  dropdown: HTMLElement;
  trigger: HTMLElement;
  listScroll: HTMLElement | null;
  popoverWidth: number | undefined;
  isDropup: boolean;
  /** A single-value panel covers its trigger; a multi-select one attaches below it. */
  coversTrigger: boolean;
  typed: boolean;
  padding: number;
  transition: string;
  state: OverlayState;
  refreshArrows: () => void;
}

/** Sizes the panel against the trigger and returns what the placement math needs. */
const measurePanel = ({ dropdown, trigger, listScroll, popoverWidth }: PlaceOverlayInput) => {
  const triggerBounds = trigger.getBoundingClientRect();
  // OVERLAY_ANCHOR_GAP rule (theme/layoutTokens): the listbox matches the
  // trigger width exactly and stays flush at triggerBounds.left.
  dropdown.style.minWidth = `${popoverWidth ?? triggerBounds.width}px`;
  dropdown.style.maxWidth = `${window.innerWidth - VIEWPORT_SIDE_MARGIN}px`;
  if (popoverWidth !== undefined && popoverWidth !== 0) {
    dropdown.style.width = `${popoverWidth}px`;
  }
  const searchBarHeight = dropdown.querySelector<HTMLElement>(':scope > *')?.offsetHeight ?? 0;
  const listContentHeight = listScroll?.scrollHeight ?? 0;
  const contentHeight = searchBarHeight + listContentHeight + verticalBorderHeight(getComputedStyle(dropdown));
  return { triggerBounds, contentHeight };
};

/** Writes a placement to the panel; unchanged repeat placements are skipped unless `force` is set. */
const writeBox = (input: PlaceOverlayInput, left: number, { top, height }: Placement, force: boolean) => {
  const cached = input.state.overlayStyle.current;
  if (!force && cached && cached.top === top && cached.maxHeight === height) {
    return;
  }
  input.dropdown.style.top = `${top}px`;
  input.dropdown.style.left = `${left}px`;
  input.dropdown.style.height = `${height}px`;
  input.dropdown.style.maxHeight = '';
  input.state.overlayStyle.current = { top, maxHeight: height };
};

/** Forces layout, restores the transition (when it was suppressed), then refreshes the scroll arrows. */
const settle = (input: PlaceOverlayInput, restoreTransition: boolean, doubleFrame: boolean) => {
  const { dropdown, source, transition, refreshArrows } = input;
  void dropdown.offsetHeight;
  if (restoreTransition && (source === 'init' || source === 'filter')) {
    dropdown.style.transition = transition;
  }
  requestAnimationFrame(() => {
    refreshArrows();
    if (doubleFrame) {
      requestAnimationFrame(refreshArrows);
    }
  });
};

/** One imperative positioning pass for the floating combobox panel (first open, list change, wheel growth). */
export const placeOverlay = (input: PlaceOverlayInput) => {
  const { source, dropdown, listScroll, state, isDropup, coversTrigger, typed, padding } = input;
  if (source === 'init' || source === 'filter') {
    dropdown.style.transition = 'none';
  }
  const { triggerBounds, contentHeight } = measurePanel(input);
  const placement = placePanel({
    source,
    triggerTop: triggerBounds.top,
    triggerBottom: triggerBounds.bottom,
    viewportHeight: window.innerHeight,
    contentHeight,
    isDropup,
    coversTrigger,
    padding,
    searchTop: state.searchTop.current,
    currentHeight: state.overlayStyle.current?.maxHeight ?? 0,
    constraint: state.growConstraint.current,
    typed,
  });
  state.searchTop.current = placement.top;
  const initial = placement.kind === 'initial';
  writeBox(input, triggerBounds.left, placement, initial);
  if (initial && listScroll) {
    listScroll.scrollTop = 0;
  }
  settle(input, placement.kind !== 'wheel', placement.kind !== 'wheel');
};

/** Runs `grow` with the panel forbidden to grow back toward the edge the user just scrolled away from. */
export const withGrowConstraint = (state: OverlayState, constraint: GrowConstraint, grow: () => void) => {
  state.growConstraint.current = constraint;
  grow();
  state.growConstraint.current = null;
};

export const createOverlayState = (): OverlayState => ({
  overlayStyle: { current: null },
  searchTop: { current: null },
  growConstraint: { current: null },
});

/** Forgets the previous open's placement. */
export const resetOverlayState = (state: OverlayState) => {
  state.overlayStyle.current = null;
  state.searchTop.current = null;
};
