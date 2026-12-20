import { hairlineWidth, keyboardFocusRingProps, wasKeyboardFocus } from '@repo/theme';

import { componentColors } from '../component-colors';

/** Scroll geometry of a column's card container. */
export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

/** Cards from the end that count as "near the bottom" for infinite scroll. */
const LOAD_MORE_LOOKAHEAD_CARDS = 2;

/** True when the column should ask for more cards: a loadable column scrolled within two cards of its end. */
export const shouldLoadMore = (
  metrics: ScrollMetrics | null,
  {
    estimateSize,
    hasMore,
    isLoading,
  }: { estimateSize: number; hasMore: boolean | undefined; isLoading: boolean | undefined },
): boolean => {
  if (!metrics || !hasMore || isLoading) {
    return false;
  }
  const remaining = metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight;
  return remaining < estimateSize * LOAD_MORE_LOOKAHEAD_CARDS;
};

const GHOST_BORDER = {
  borderWidth: hairlineWidth,
  borderColor: componentColors.interactive.border,
  borderStyle: 'dashed' as const,
};

const FOCUSED_BACKGROUND = { backgroundColor: 'accentBackground' } as const;

const NO_OUTLINE = { outlineWidth: 0 } as const;

/** The origin card renders as a dashed silhouette while it is the moving gap. */
const ghostProps = (ghost: boolean) => (ghost ? GHOST_BORDER : {});

/** Focused card: accent fill, plus the focus ring only when focus arrived by keyboard. */
const focusProps = (isFocused: boolean) => {
  if (!isFocused) {
    return NO_OUTLINE;
  }
  const ring = wasKeyboardFocus() ? keyboardFocusRingProps : NO_OUTLINE;
  return { ...FOCUSED_BACKGROUND, ...ring, 'data-kanban-focused': 'true' };
};

export interface CardStateInput {
  ghost: boolean;
  isFocused: boolean;
  isNew: boolean;
  draggable: boolean;
}

/** Per-state chrome of one card: ghost silhouette, focus, enter animation and drag affordance. */
export const cardStateProps = ({ ghost, isFocused, isNew, draggable }: CardStateInput) => ({
  // Enter clauses (the card's press scale lives at the call site, which owns `scale`).
  ...(isNew ? { opacity: 'enter:0' } : undefined),
  ...ghostProps(ghost),
  ...focusProps(isFocused),
  ...(draggable ? { 'data-kanban-draggable': 'true' } : undefined),
  cursor: draggable ? 'grab' : 'pointer',
});

export interface Point {
  x: number;
  y: number;
}

export interface OverlayPosOptions {
  phase: 'pointer' | 'keyboard' | 'settling';
  settleTo: Point | undefined;
  keyboardPos: Point | undefined;
  pointerPos: Point | null;
  initialPos: Point | undefined;
}

/** Settling and keyboard phases pin to their own slot; otherwise the pointer (or first known) position wins. */
export const resolveOverlayPos = ({ phase, settleTo, keyboardPos, pointerPos, initialPos }: OverlayPosOptions) => {
  const pinned = phase === 'settling' ? settleTo : keyboardPos;
  if (phase !== 'pointer' && pinned) {
    return pinned;
  }
  const known = pointerPos ?? initialPos;
  return known ?? keyboardPos ?? settleTo ?? null;
};

// Raised drag shadow: the house $4 elevation tier (single light source,
// blur = 2 x y-offset — Axiom 14 OPTICS). Explicit props because the lift is
// a gesture state, not the board's resting elevation knob; values mirror
// forms/InputParts + Accordion's cardElevationShadow.
const LIFT_SHADOW = {
  shadowColor: '#000',
  shadowOffset: { width: 0, height: 10 },
  shadowOpacity: 0.15,
  shadowRadius: 20,
} as const;

/** Lifted cards scale up, tilt and cast the raised shadow; a settling card is flat. */
export const liftStyle = (lifted: boolean) =>
  lifted ? { scale: 1.03, rotate: '2.5deg', ...LIFT_SHADOW } : { scale: 1, rotate: '0deg' };
