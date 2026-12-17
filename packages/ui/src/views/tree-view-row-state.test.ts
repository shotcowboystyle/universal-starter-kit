import { describe, expect, it } from 'vitest';

import { treeRowState } from './tree-view-row-state';
import type { RowStateInput } from './tree-view-row-state';
import type { TreeDragUi, TreeMotion, TreeNode } from './tree-view-types';

const node: TreeNode = { id: 'n', label: 'N' };

const base: RowStateInput<unknown> = {
  node,
  collapsedSelectedAncestors: new Set(),
  motion: null,
  dragUi: null,
  settle: null,
  transition: 'quick',
};

const motion = (phase: TreeMotion['phase'], entering: string[], deltas: [string, number][]): TreeMotion => ({
  phase,
  entering: new Set(entering),
  deltas: new Map(deltas),
});

const dragWith = (over: Partial<TreeDragUi<unknown>>): TreeDragUi<unknown> => ({
  mode: 'pointer',
  node,
  session: { nodeId: 'other', sourceParentId: null, sourceIndex: 0, target: { parentId: null, index: 0 } },
  subtree: new Set(),
  sourceDepth: 0,
  homeX: 0,
  width: 0,
  height: 0,
  indicator: null,
  ...over,
});

describe(treeRowState, () => {
  it('is idle without selection, motion or drag', () => {
    expect(treeRowState(base)).toStrictEqual({
      isSelected: false,
      isDropParent: false,
      background: 'transparent',
      y: 0,
      opacity: 1,
      transition: 'quick',
    });
  });

  it('paints the selected row with the accent fill', () => {
    const state = treeRowState({ ...base, selectedId: 'n' });
    expect(state.isSelected).toBe(true);
    expect(state.background).toBe('$accentBackground');
  });

  it('gives a collapsed ancestor of the selection the muted fill', () => {
    const state = treeRowState({ ...base, selectedId: 'child', collapsedSelectedAncestors: new Set(['n']) });
    expect(state.isSelected).toBe(false);
    expect(state.background).not.toBe('transparent');
    expect(state.background).not.toBe('$accentBackground');
  });

  it('inverts armed rows to their previous offset without a tween', () => {
    const state = treeRowState({ ...base, motion: motion('armed', [], [['n', 24]]) });
    expect(state).toMatchObject({ y: 24, opacity: 1, transition: 'none' });
  });

  it('hides armed entering rows and lifts them into place', () => {
    const state = treeRowState({ ...base, motion: motion('armed', ['n'], []) });
    expect(state).toMatchObject({ y: -4, opacity: 0, transition: 'none' });
  });

  it('keeps the knob tween for armed rows that do not move and for playing motion', () => {
    expect(treeRowState({ ...base, motion: motion('armed', [], []) }).transition).toBe('quick');
    expect(treeRowState({ ...base, motion: motion('play', ['n'], [['n', 9]]) })).toMatchObject({
      y: 0,
      opacity: 1,
      transition: 'quick',
    });
  });

  it('dims the dragged subtree and highlights the nest-into parent', () => {
    const dim = treeRowState({ ...base, dragUi: dragWith({ subtree: new Set(['n']) }) });
    expect(dim.opacity).toBeLessThan(1);
    const parent = treeRowState({
      ...base,
      dragUi: dragWith({ indicator: { kind: 'into', parentId: 'n' } }),
    });
    expect(parent.isDropParent).toBe(true);
    expect(parent.background).not.toBe('transparent');
    const other = treeRowState({ ...base, dragUi: dragWith({ indicator: { kind: 'into', parentId: 'x' } }) });
    expect(other.isDropParent).toBe(false);
    const line = treeRowState({ ...base, dragUi: dragWith({ indicator: { kind: 'line', flatIndex: 0, depth: 0 } }) });
    expect(line.isDropParent).toBe(false);
  });

  it('hides the row whose overlay is settling onto it', () => {
    const settle = { node, width: 1, height: 1, to: { x: 0, y: 0 }, hideId: 'n' };
    expect(treeRowState({ ...base, settle }).opacity).toBe(0);
    expect(treeRowState({ ...base, settle: { ...settle, hideId: 'x' } }).opacity).toBe(1);
  });
});
