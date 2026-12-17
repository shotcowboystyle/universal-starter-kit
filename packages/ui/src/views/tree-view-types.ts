import type { RegisterableHotkey } from '@tanstack/react-hotkeys';
import type { ReactNode } from 'react';
import type { YStackProps } from 'tamagui';

import type { TreeDragSession, TreeDropIndicator, TreeDropTarget } from './tree-view-dnd';

export interface ScrollAttempt {
  target: number;
  width: number;
  height: number;
  contentHeight: number;
}

/**
 * A node in a tree structure.
 *
 * @template T - Additional data type stored on the node
 */
export interface TreeNode<T = unknown> {
  /** Unique node identifier */
  id: string;
  /** Display label */
  label: string;
  /** Child nodes */
  children?: TreeNode<T>[];
  /** Additional data */
  data?: T;
  /** Optional leading icon (closed / leaf state) */
  icon?: ReactNode;
  /** Optional leading icon when the branch is expanded */
  iconWhenExpanded?: ReactNode;
}

/**
 * Configurable hotkey bindings for the TreeView component.
 */
export interface TreeViewHotkeys {
  /** Move focus to next visible node (default: ArrowDown) */
  next?: RegisterableHotkey;
  /** Move focus to previous visible node (default: ArrowUp) */
  prev?: RegisterableHotkey;
  /** Expand focused node (default: ArrowRight) */
  expand?: RegisterableHotkey;
  /** Collapse focused node (default: ArrowLeft) */
  collapse?: RegisterableHotkey;
  /** Toggle expand/collapse on focused branch (default: Space) */
  toggle?: RegisterableHotkey;
  /** Select the focused node (default: Enter) */
  select?: RegisterableHotkey;
  /** Move focus to first visible node (default: Home) */
  first?: RegisterableHotkey;
  /** Move focus to last visible node (default: End) */
  last?: RegisterableHotkey;
}

export type TreeViewDisplay = 'default' | 'compressed';

/**
 * Props for the generic TreeView component.
 *
 * @template T - Additional data type stored on the nodes
 */
export interface TreeViewProps<T = unknown> extends Omit<YStackProps, 'children' | 'display'> {
  /** Tree nodes to render */
  nodes: TreeNode<T>[];
  /** Render function for each node (defaults to rendering node.label) */
  renderNode?: (node: TreeNode<T>, depth: number) => ReactNode;
  /** Called when a node is expanded/collapsed */
  onNodeToggle?: (node: TreeNode<T>) => void;
  /** Called when a node is selected/clicked */
  onNodeSelect?: (node: TreeNode<T>) => void;
  /**
   * Called when a node is reordered by drag or keyboard. `target.index` is
   * the insertion position among the destination parent's children with the
   * moved node removed (0-based), so consumers can apply the move directly
   * with `applyTreeMove(nodes, nodeId, target)`. Opt-in: without this prop no
   * drag affordance renders and Space keeps its expand/collapse binding.
   */
  onNodeMove?: (nodeId: string, target: TreeDropTarget) => void;
  /** Estimated size of each row in pixels */
  estimateSize?: number;
  /** Number of items to render outside visible area (default: 10) */
  overscan?: number;
  /** Height of the scrollable container in pixels */
  height?: number;
  /** Initial vertical offset in layout pixels, restored once after usable list layout. */
  initialScrollOffset?: number;
  /** Observed, bounded vertical offset. Does not report unacknowledged scroll commands. */
  onScrollOffsetChange?: (offset: number) => void;
  /** Message shown when there are no nodes */
  emptyMessage?: string;
  /** Controlled expansion; takes precedence over initial expansion props. */
  expandedIds?: string[];
  /** Next complete expansion set from a user toggle or explicit reveal. */
  onExpandedIdsChange?: (ids: string[]) => void;
  /** Expand ancestors and reveal this row. Change requestId to reveal the same ID again. */
  revealRequest?: { id: string; requestId: number };
  /** Called once when the current reveal target is measured, mounted and visible. */
  onRevealComplete?: (request: { id: string; requestId: number }) => void;
  /** Initially expanded node IDs (wins over expandByDefault when provided) */
  defaultExpandedIds?: string[];
  /** Expand every branch on initial load */
  expandByDefault?: boolean;
  /** Density — compressed uses smaller row/icon/type sizes (EUI-style) */
  display?: TreeViewDisplay;
  /** Show caret arrows next to branches (default: true) */
  showExpansionArrows?: boolean;
  /** Sticky selected node id (separate from keyboard focus) */
  selectedId?: string;
  /** Accessible name for the tree (also accepts aria-label via stack props) */
  ariaLabel?: string;
  /** Configurable keyboard shortcut overrides */
  hotkeys?: TreeViewHotkeys;
}

/**
 * Flattened tree node used internally for virtualization.
 */
export interface FlatNode<T> {
  node: TreeNode<T>;
  depth: number;
  hasChildren: boolean;
  isExpanded: boolean;
  index: number;
  parentId: string | null;
}

/**
 * One toggle's worth of row motion. `armed` renders rows at their previous
 * position (FLIP invert) / hidden (enter) with the tween suppressed; one
 * frame later `play` releases everyone to identity with
 * `knobProps.transition` so the whole toggle tweens (Axiom 4).
 */
export interface TreeMotion {
  phase: 'armed' | 'play';
  entering: Set<string>;
  deltas: Map<string, number>;
}

/** Active drag session UI state (pointer ghost or keyboard insertion point). */
export interface TreeDragUi<T> {
  mode: 'pointer' | 'keyboard';
  node: TreeNode<T>;
  session: TreeDragSession;
  /** Dragged node + descendants (dimmed; invalid as drop targets). */
  subtree: Set<string>;
  sourceDepth: number;
  /**
   * Container-relative x of the row box at lift (rows span edge-to-edge —
   * SP-EDGE — so every settle destination shares this left edge).
   */
  homeX: number;
  /** Ghost clone chrome size (pointer mode). */
  width: number;
  height: number;
  indicator: TreeDropIndicator | null;
  /** Ghost position in list-container coordinates (pointer mode, 1:1). */
  ghost?: { x: number; y: number };
}

/** Overlay settle leap after a pointer drop/cancel (FLIP settle). */
export interface TreeSettle<T> {
  node: TreeNode<T>;
  width: number;
  height: number;
  to: { x: number; y: number };
  /** Row hidden while the overlay is its visual (committed drops only). */
  hideId?: string;
}
