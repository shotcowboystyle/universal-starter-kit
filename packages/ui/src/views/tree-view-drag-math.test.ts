import { describe, expect, it } from 'vitest';

import { flattenDndRows, treeKeyboardLift } from './tree-view-dnd';
import {
  autoScrollTarget,
  canCommitDrop,
  canStartTreeDrag,
  dragOverlayModel,
  ghostPoint,
  heightAbove,
  keyboardLiftFor,
  keyboardLiftUi,
  keyboardUi,
  lineScrollTarget,
  moveFlipPhase,
  overlayLift,
  resolveMoveFlip,
  pointerLiftUi,
  pointerUi,
  settleFor,
  treeSettleDestination,
  withDropHit,
} from './tree-view-drag-math';
import { flattenTree } from './tree-view-model';
import type { TreeDragUi, TreeNode } from './tree-view-types';

const tree: TreeNode[] = [
  {
    id: 'a',
    label: 'Alpha',
    children: [
      { id: 'a1', label: 'Apple' },
      { id: 'a2', label: 'Avocado' },
    ],
  },
  { id: 'b', label: 'Beta' },
  { id: 'c', label: 'Gamma', children: [{ id: 'c1', label: 'Gem' }] },
];

const height = (id: string): number => (id === 'b' ? 40 : 20);
const expanded = new Set(['a']);
const visibleIds = flattenTree(tree, expanded).map((r) => r.node.id);
const dndRows = flattenDndRows(tree, expanded);

const settleInput = (over: Partial<Parameters<typeof treeSettleDestination<unknown>>[0]> = {}) => ({
  nodes: tree,
  expandedIds: expanded,
  nodeId: 'b',
  homeX: 8,
  to: { parentId: null, index: 0 },
  canCommit: true,
  visibleIds,
  dndRows,
  getHeight: height,
  scrollTop: 10,
  ...over,
});

describe(heightAbove, () => {
  it('sums the rows above and tolerates out-of-range counts', () => {
    expect(heightAbove(['a', 'b', 'c'], 2, height)).toBe(60);
    expect(heightAbove(['a', 'b'], 10, height)).toBe(60);
    expect(heightAbove(['a', 'b'], -1, height)).toBe(0);
  });
});

describe(treeSettleDestination, () => {
  it('settles a cancel on the origin slot', () => {
    const result = treeSettleDestination(settleInput({ canCommit: false }));
    expect(result).toStrictEqual({ expectedIds: null, dest: { x: 8, y: 60 - 10 } });
  });

  it('settles a cancel at the top when the origin row is not visible', () => {
    const result = treeSettleDestination(settleInput({ canCommit: false, nodeId: 'ghost' }));
    expect(result.dest).toStrictEqual({ x: 8, y: -10 });
  });

  it('settles a committed move on the post-move slot', () => {
    const result = treeSettleDestination(settleInput());
    expect(result.expectedIds).toStrictEqual(['b', 'a', 'a1', 'a2', 'c']);
    expect(result.dest).toStrictEqual({ x: 8, y: -10 });
  });

  it('settles onto a collapsed parent when the moved row will be hidden', () => {
    const result = treeSettleDestination(settleInput({ to: { parentId: 'c', index: 0 } }));
    expect(result.expectedIds).toStrictEqual(['a', 'a1', 'a2', 'c']);
    expect(result.dest).toStrictEqual({ x: 8, y: 100 - 10 });
  });

  it('falls back to the top when the parent row is unknown', () => {
    const result = treeSettleDestination(settleInput({ to: { parentId: 'c', index: 0 }, dndRows: [] }));
    expect(result.dest.y).toBe(-10);
  });
});

describe(canCommitDrop, () => {
  it('needs the request, a real move and a handler', () => {
    expect(canCommitDrop(true, { commit: true }, true)).toBe(true);
    expect(canCommitDrop(false, { commit: true }, true)).toBe(false);
    expect(canCommitDrop(true, { commit: false }, true)).toBe(false);
    expect(canCommitDrop(true, { commit: true }, false)).toBe(false);
  });
});

const session = treeKeyboardLift(tree, 'b');
if (!session) {
  throw new Error('fixture must be liftable');
}
const flatB = flattenTree(tree, expanded).find((r) => r.node.id === 'b');
if (!flatB) {
  throw new Error('fixture row must exist');
}
const rect = { left: 10, top: 100, width: 200, height: 30 };
const container = { left: 0, top: 40, width: 400, height: 300 };

describe(pointerLiftUi, () => {
  it('starts the ghost over the source row', () => {
    const ui = pointerLiftUi(flatB, session, tree, rect, container);
    expect(ui).toMatchObject({
      mode: 'pointer',
      homeX: 10,
      width: 200,
      height: 30,
      indicator: null,
      ghost: { x: 10, y: 60 },
      sourceDepth: 0,
    });
    expect([...ui.subtree]).toStrictEqual(['b']);
  });
});

describe(keyboardLiftUi, () => {
  it('has no ghost and indicates the source slot', () => {
    const ui = keyboardLiftUi(flatB, session, tree, dndRows, 24);
    expect(ui).toMatchObject({ mode: 'keyboard', homeX: 0, width: 0, height: 24 });
    expect(ui.indicator).not.toBeNull();
    expect(ui.ghost).toBeUndefined();
  });
});

describe('drag mode selectors', () => {
  const pointer: TreeDragUi<unknown> = pointerLiftUi(flatB, session, tree, rect, container);
  const keyboard: TreeDragUi<unknown> = keyboardLiftUi(flatB, session, tree, dndRows, 24);

  it('pick their own mode only', () => {
    expect(pointerUi(pointer)).toBe(pointer);
    expect(pointerUi(keyboard)).toBeNull();
    expect(pointerUi(null)).toBeNull();
    expect(keyboardUi(keyboard)).toBe(keyboard);
    expect(keyboardUi(pointer)).toBeNull();
    expect(keyboardUi(null)).toBeNull();
  });

  it('settle only pointer drags, hiding the row for committed drops', () => {
    expect(settleFor(keyboard, { x: 1, y: 2 }, true)).toBeNull();
    expect(settleFor(pointer, { x: 1, y: 2 }, true)).toStrictEqual({
      node: pointer.node,
      width: 200,
      height: 30,
      to: { x: 1, y: 2 },
      hideId: 'b',
    });
    expect(settleFor(pointer, { x: 1, y: 2 }, false)).not.toHaveProperty('hideId');
  });

  it('apply a hit-test result and ignore a miss', () => {
    const hit = { target: { parentId: 'a', index: 1 }, indicator: { kind: 'into' as const, parentId: 'a' } };
    const moved = withDropHit(pointer, hit);
    expect(moved.session.target).toStrictEqual({ parentId: 'a', index: 1 });
    expect(moved.indicator).toStrictEqual(hit.indicator);
    expect(withDropHit(pointer, null)).toBe(pointer);
  });
});

describe(ghostPoint, () => {
  it('keeps the grab offset under the pointer', () => {
    expect(ghostPoint({ left: 10, top: 20 }, { x: 100, y: 200 }, { x: 5, y: 6 })).toStrictEqual({ x: 85, y: 174 });
    expect(ghostPoint(undefined, { x: 100, y: 200 }, { x: 5, y: 6 })).toStrictEqual({ x: 95, y: 194 });
  });
});

describe(canStartTreeDrag, () => {
  it('requires reorder, a window, no active drag and the primary button', () => {
    expect(canStartTreeDrag(true, true, false, 0)).toBe(true);
    expect(canStartTreeDrag(true, true, false, new Map<string, number>().get('button'))).toBe(true);
    expect(canStartTreeDrag(false, true, false, 0)).toBe(false);
    expect(canStartTreeDrag(true, false, false, 0)).toBe(false);
    expect(canStartTreeDrag(true, true, true, 0)).toBe(false);
    expect(canStartTreeDrag(true, true, false, 2)).toBe(false);
  });
});

describe(autoScrollTarget, () => {
  const box = { top: 0, bottom: 300, height: 300 };

  it('is idle without a box or away from the edges', () => {
    expect(
      autoScrollTarget({
        rect: new Map<string, { top: number; bottom: number; height: number }>().get('box'),
        pointerY: 0,
        offset: 50,
        getContentHeight: () => 1000,
      }),
    ).toBe(50);
    expect(autoScrollTarget({ rect: box, pointerY: 150, offset: 50, getContentHeight: () => 1000 })).toBe(50);
  });

  it('scrolls up at the top edge and down at the bottom edge', () => {
    expect(autoScrollTarget({ rect: box, pointerY: 0, offset: 50, getContentHeight: () => 1000 })).toBeLessThan(50);
    expect(autoScrollTarget({ rect: box, pointerY: 300, offset: 50, getContentHeight: () => 1000 })).toBeGreaterThan(
      50,
    );
  });

  it('clamps to the scrollable range', () => {
    expect(autoScrollTarget({ rect: box, pointerY: 0, offset: 0, getContentHeight: () => 1000 })).toBe(0);
    expect(autoScrollTarget({ rect: box, pointerY: 300, offset: 700, getContentHeight: () => 1000 })).toBe(700);
  });
});

describe(lineScrollTarget, () => {
  it('scrolls only line indicators, clamped to the last row', () => {
    expect(lineScrollTarget({ kind: 'line', flatIndex: 2, depth: 0 }, 5)).toBe(2);
    expect(lineScrollTarget({ kind: 'line', flatIndex: 9, depth: 0 }, 5)).toBe(4);
    expect(lineScrollTarget({ kind: 'line', flatIndex: 0, depth: 0 }, 0)).toBeNull();
    expect(lineScrollTarget({ kind: 'into', parentId: 'a' }, 5)).toBeNull();
  });
});

describe(moveFlipPhase, () => {
  const pending = { prevIds: ['a', 'b'], expectedIds: ['b', 'a'] };

  it('waits for the move, arms on the expected order, discards anything else', () => {
    expect(moveFlipPhase(pending, ['a', 'b'])).toBe('waiting');
    expect(moveFlipPhase(pending, ['b', 'a'])).toBe('arm');
    expect(moveFlipPhase(pending, ['a', 'c'])).toBe('discard');
    expect(moveFlipPhase(pending, ['a'])).toBe('discard');
  });
});

describe(keyboardLiftFor, () => {
  it('lifts a liftable row at its measured height', () => {
    const ui = keyboardLiftFor(tree, flatB, dndRows, () => 33);
    expect(ui).toMatchObject({ mode: 'keyboard', height: 33 });
  });

  it('is null without a row or for an unknown node', () => {
    expect(keyboardLiftFor(tree, undefined, dndRows, height)).toBeNull();
    expect(keyboardLiftFor(tree, { ...flatB, node: { id: 'nope', label: 'x' } }, dndRows, height)).toBeNull();
  });
});

const rows = () => 10;

describe(resolveMoveFlip, () => {
  const pending = { prevIds: ['a', 'b'], expectedIds: ['b', 'a'] };

  it('keeps waiting until the move renders', () => {
    expect(resolveMoveFlip(pending, ['a', 'b'], rows)).toStrictEqual({ done: false, motion: null });
  });

  it('arms the FLIP for the expected order', () => {
    const { done, motion } = resolveMoveFlip(pending, ['b', 'a'], rows);
    expect(done).toBe(true);
    expect(motion?.phase).toBe('armed');
  });

  it('drops the FLIP for any other order', () => {
    expect(resolveMoveFlip(pending, ['x'], rows)).toStrictEqual({ done: true, motion: null });
  });
});

describe(dragOverlayModel, () => {
  const pointer: TreeDragUi<unknown> = pointerLiftUi(flatB, session, tree, rect, container);
  const keyboard: TreeDragUi<unknown> = keyboardLiftUi(flatB, session, tree, dndRows, 24);
  const settle = settleFor(pointer, { x: 7, y: 9 }, true);
  if (!settle) {
    throw new Error('pointer drags settle');
  }

  it('shows the ghost clone at the pointer position while carried', () => {
    expect(dragOverlayModel(pointer, null)).toMatchObject({
      phase: 'pointer',
      x: 10,
      y: 60,
      width: 200,
      height: 30,
      hasChildren: false,
    });
  });

  it('leaps to the settle destination once the pointer is released', () => {
    expect(dragOverlayModel(null, settle)).toMatchObject({ phase: 'settling', x: 7, y: 9, width: 200, height: 30 });
  });

  it('shows nothing for keyboard drags or when idle', () => {
    expect(dragOverlayModel(keyboard, null)).toBeNull();
    expect(dragOverlayModel(null, null)).toBeNull();
  });

  it('reports whether the dragged node has children', () => {
    const [parent] = tree;
    const ui: TreeDragUi<unknown> = { ...pointer, node: parent };
    expect(dragOverlayModel(ui, null)?.hasChildren).toBe(true);
  });
});

describe(overlayLift, () => {
  it('scales and shadows a carried row, flat while settling', () => {
    expect(overlayLift('pointer')).toMatchObject({ scale: 1.03, shadowColor: '$shadowColor' });
    expect(overlayLift('settling')).toStrictEqual({ scale: 1 });
  });
});
