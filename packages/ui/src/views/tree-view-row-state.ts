import type { TransitionProp } from 'tamagui';

import { componentColors } from '../component-colors';

import type { TreeDropIndicator } from './tree-view-dnd';
import type { TreeDragUi, TreeMotion, TreeNode, TreeSettle } from './tree-view-types';

const ACCENT_BACKGROUND = '$accentBackground';

/** Entering rows rise this many px into their slot (subtle, from the parent). */
const ENTER_RISE_PX = -4;

const DRAGGED_ROW_OPACITY = 0.4;

/** Armed (FLIP-inverted) rows start offset: entering rows rise in, survivors sit at their previous position. */
const armedRowOffset = (entering: boolean, delta: number): number => (entering ? ENTER_RISE_PX : delta);

const rowOpacityFor = ({
  isSettleHidden,
  armed,
  entering,
  inDraggedSubtree,
}: {
  isSettleHidden: boolean;
  armed: boolean;
  entering: boolean;
  inDraggedSubtree: boolean;
}): number => {
  if (isSettleHidden || (armed && entering)) {
    return 0;
  }
  return inDraggedSubtree ? DRAGGED_ROW_OPACITY : 1;
};

/** Nest-into parent highlight wins while a drag is active (drop-target affordance). */
const rowBackground = ({
  isDropParent,
  isSelected,
  containsSelected,
}: {
  isDropParent: boolean;
  isSelected: boolean;
  containsSelected: boolean;
}): string => {
  if (isDropParent) {
    return componentColors.interactive.background;
  }
  if (isSelected) {
    return ACCENT_BACKGROUND;
  }
  return containsSelected ? componentColors.interactive.background : 'transparent';
};

/** Whether the indicator nests into this row. */
const isDropParentOf = (indicator: TreeDropIndicator | null | undefined, nodeId: string): boolean =>
  indicator?.kind === 'into' && indicator.parentId === nodeId;

export interface RowStateInput<T> {
  node: TreeNode<T>;
  selectedId?: string | undefined;
  collapsedSelectedAncestors: ReadonlySet<string>;
  motion: TreeMotion | null;
  dragUi: TreeDragUi<T> | null;
  settle: TreeSettle<T> | null;
  /** The knob transition, or undefined/'' when animation is off. */
  transition?: TransitionProp | undefined;
}

export interface RowState {
  isSelected: boolean;
  isDropParent: boolean;
  background: string;
  y: number;
  opacity: number;
  transition: TransitionProp | undefined;
}

/** Everything a row derives from selection, FLIP motion and drag state. */
export const treeRowState = <T>({
  node,
  selectedId,
  collapsedSelectedAncestors,
  motion,
  dragUi,
  settle,
  transition,
}: RowStateInput<T>): RowState => {
  const isSelected = selectedId !== undefined && selectedId === node.id;
  // FLIP/enter styles for this toggle (identity when idle).
  const armed = motion?.phase === 'armed';
  const entering = motion?.entering.has(node.id) ?? false;
  const delta = motion?.deltas.get(node.id) ?? 0;
  // Drag states: the lifted subtree dims in place (the ghost is the
  // carried visual); the moved row hides while the overlay settles
  // onto its final slot.
  const inDraggedSubtree = dragUi?.subtree.has(node.id) ?? false;
  const isSettleHidden = settle?.hideId === node.id;
  const isDropParent = isDropParentOf(dragUi?.indicator, node.id);
  const containsSelected = collapsedSelectedAncestors.has(node.id);
  return {
    isSelected,
    isDropParent,
    background: rowBackground({ isDropParent, isSelected, containsSelected }),
    y: armed ? armedRowOffset(entering, delta) : 0,
    opacity: rowOpacityFor({ isSettleHidden, armed, entering, inDraggedSubtree }),
    // Armed rows apply their inverted offset instantly; everyone else
    // keeps the knob tween (also covers hover/press fills — A-STATE).
    transition: armed && (entering || delta !== 0) ? 'none' : transition,
  };
};
