import type { TreeNode } from '../views/TreeView';

import type { FlatTreeRow } from './tree-select-model';

/** Keys that open the closed combobox trigger. */
const OPEN_KEYS = new Set(['Enter', ' ', 'ArrowDown']);

export const isOpenKey = (key: string | undefined): boolean => key !== undefined && OPEN_KEYS.has(key);

interface KeyEffect {
  /** Show the keyboard focus ring. */
  ring?: boolean;
  /** Next active index, computed from the previous one. */
  move?: (prev: number) => number;
  toggle?: TreeNode;
  commit?: TreeNode;
  close?: boolean;
}

interface KeyContext {
  rows: FlatTreeRow[];
  activeIndex: number;
  current: FlatTreeRow | undefined;
}

const wrapStep = (delta: number, count: number) => (prev: number) => (count === 0 ? 0 : (prev + delta + count) % count);

const expandOrDescend = ({ rows, activeIndex, current }: KeyContext): KeyEffect | undefined => {
  if (!current?.hasChildren) {
    return undefined;
  }
  if (!current.isExpanded) {
    return { ring: true, toggle: current.node };
  }
  return { ring: true, move: activeIndex + 1 < rows.length ? () => activeIndex + 1 : undefined };
};

const collapse = ({ current }: KeyContext): KeyEffect | undefined =>
  current && { ring: true, toggle: current.isExpanded ? current.node : undefined };

const KEY_EFFECTS = new Map<string, (ctx: KeyContext) => KeyEffect | undefined>([
  ['ArrowDown', ({ rows }) => ({ ring: true, move: wrapStep(1, rows.length) })],
  ['ArrowUp', ({ rows }) => ({ ring: true, move: wrapStep(-1, rows.length) })],
  ['Home', () => ({ ring: true, move: () => 0 })],
  ['End', ({ rows }) => ({ ring: true, move: () => Math.max(0, rows.length - 1) })],
  ['ArrowRight', expandOrDescend],
  ['ArrowLeft', collapse],
  ['Enter', ({ current }) => current && { commit: current.node }],
  ['Escape', () => ({ close: true })],
]);

export interface TreeKeyArgs {
  key: string;
  preventDefault: () => void;
  rows: FlatTreeRow[];
  activeIndex: number;
  setActiveIndex: (next: number | ((prev: number) => number)) => void;
  setKeyboardRing: (next: boolean) => void;
  toggle: (node: TreeNode) => void;
  onCommit: (node: TreeNode) => void;
  onClose: () => void;
}

/** Applies one search-box key to the tree: roving active row, expand / collapse, commit, close. */
export const handleTreeKeys = (args: TreeKeyArgs) => {
  const { key, rows, activeIndex } = args;
  const effect = KEY_EFFECTS.get(key)?.({ rows, activeIndex, current: rows[activeIndex] });
  if (!effect) {
    return;
  }
  args.preventDefault();
  if (effect.ring) {
    args.setKeyboardRing(true);
  }
  if (effect.move) {
    args.setActiveIndex(effect.move);
  }
  if (effect.toggle) {
    args.toggle(effect.toggle);
  }
  if (effect.commit) {
    args.onCommit(effect.commit);
  }
  if (effect.close) {
    args.onClose();
  }
};
