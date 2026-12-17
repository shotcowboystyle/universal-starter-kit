import { describe, expect, it } from 'vitest';

import {
  advanceTypeahead,
  armedMotion,
  collapseAction,
  collectBranchIds,
  expandAction,
  flattenTree,
  initialExpandedIds,
  initialScrollLanded,
  isPositiveLength,
  isTypeaheadKey,
  isUserScroll,
  needsExpansionNotice,
  nextFocusIndex,
  prevFocusIndex,
  releasedMotion,
  rowIntersectsViewport,
  sameIdSet,
  sameScrollAttempt,
  toggleAction,
  typeaheadIndex,
} from './tree-view-model';
import type { TreeNode } from './tree-view-types';

const tree: TreeNode[] = [
  {
    id: 'a',
    label: 'Alpha',
    children: [
      { id: 'a1', label: 'Apple' },
      { id: 'a2', label: 'Avocado', children: [{ id: 'a2x', label: 'Seed' }] },
    ],
  },
  { id: 'b', label: 'Beta' },
];

const none = { ctrlKey: false, metaKey: false, altKey: false };

describe(collectBranchIds, () => {
  it('collects every node that has children', () => {
    expect([...collectBranchIds(tree)].toSorted()).toStrictEqual(['a', 'a2']);
  });
});

describe(initialExpandedIds, () => {
  it('prefers explicit ids over expand-by-default', () => {
    expect([...initialExpandedIds(tree, ['b'], true)]).toStrictEqual(['b']);
    expect([...initialExpandedIds(tree, undefined, true)].toSorted()).toStrictEqual(['a', 'a2']);
    expect(initialExpandedIds(tree, undefined, false).size).toBe(0);
  });
});

describe(flattenTree, () => {
  it('lists only rows under expanded branches with depth, parent and index', () => {
    const rows = flattenTree(tree, new Set(['a']));
    expect(rows.map((r) => [r.node.id, r.depth, r.parentId, r.index])).toStrictEqual([
      ['a', 0, null, 0],
      ['a1', 1, 'a', 1],
      ['a2', 1, 'a', 2],
      ['b', 0, null, 3],
    ]);
    expect(rows[0]).toMatchObject({ hasChildren: true, isExpanded: true });
    expect(rows[2]).toMatchObject({ hasChildren: true, isExpanded: false });
    expect(rows[3]).toMatchObject({ hasChildren: false, isExpanded: false });
  });
});

describe(sameIdSet, () => {
  it('compares membership, not identity', () => {
    expect(sameIdSet(new Set(['a', 'b']), new Set(['b', 'a']))).toBe(true);
    expect(sameIdSet(new Set(['a']), new Set(['a', 'b']))).toBe(false);
    expect(sameIdSet(new Set(['a', 'c']), new Set(['a', 'b']))).toBe(false);
  });
});

const height = () => 10;

describe(armedMotion, () => {
  it('arms a FLIP when an expansion moves rows', () => {
    const motion = armedMotion(tree, new Set(), new Set(['a']), height);
    expect(motion?.phase).toBe('armed');
    expect(motion?.entering.has('a1')).toBe(true);
    expect(motion?.deltas.get('b')).toBe(-20);
  });

  it('is null when nothing visible changes', () => {
    expect(armedMotion(tree, new Set(), new Set(['a2']), height)).toBeNull();
  });
});

describe(releasedMotion, () => {
  it('plays only an armed motion', () => {
    const armed = { phase: 'armed' as const, entering: new Set<string>(), deltas: new Map<string, number>() };
    expect(releasedMotion(armed)?.phase).toBe('play');
    const playing = { ...armed, phase: 'play' as const };
    expect(releasedMotion(playing)).toBe(playing);
    expect(releasedMotion(null)).toBeNull();
  });
});

describe(isPositiveLength, () => {
  it('accepts only finite positive lengths', () => {
    expect(isPositiveLength(1)).toBe(true);
    expect(isPositiveLength(0)).toBe(false);
    expect(isPositiveLength(Number.NaN)).toBe(false);
    expect(isPositiveLength(Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe(sameScrollAttempt, () => {
  const bounds = { width: 100, height: 200, contentHeight: 900 };
  const attempted = { target: 50, ...bounds };

  it('matches only an identical target, viewport and content', () => {
    expect(sameScrollAttempt(undefined, 50, bounds)).toBe(false);
    expect(sameScrollAttempt(attempted, 50, bounds)).toBe(true);
    expect(sameScrollAttempt(attempted, 60, bounds)).toBe(false);
    expect(sameScrollAttempt(attempted, 50, { ...bounds, width: 90 })).toBe(false);
    expect(sameScrollAttempt(attempted, 50, { ...bounds, contentHeight: 1000 })).toBe(false);
  });
});

describe(isUserScroll, () => {
  it('is a user scroll only before a restore was issued and when the offset moved', () => {
    expect(isUserScroll(undefined, 10, 0)).toBe(true);
    expect(isUserScroll(undefined, 10, 10)).toBe(false);
    expect(isUserScroll({ target: 1, width: 1, height: 1, contentHeight: 1 }, 10, 0)).toBe(false);
  });
});

describe(initialScrollLanded, () => {
  it('is exact before an attempt and within a pixel after', () => {
    expect(initialScrollLanded({ offset: 100 }, 100, 500)).toBe(true);
    expect(initialScrollLanded({ offset: 100 }, 100.5, 500)).toBe(false);
    const attempted = { target: 100, width: 1, height: 1, contentHeight: 1 };
    expect(initialScrollLanded({ offset: 100, attempted }, 100.5, 500)).toBe(true);
    expect(initialScrollLanded({ offset: 100, attempted }, 98, 500)).toBe(false);
  });

  it('targets the scrollable maximum when the offset is out of range', () => {
    expect(initialScrollLanded({ offset: 900 }, 500, 500)).toBe(true);
  });
});

describe(needsExpansionNotice, () => {
  it('notifies when nothing was announced or the set differs', () => {
    expect(needsExpansionNotice(undefined, new Set(['a']))).toBe(true);
    expect(needsExpansionNotice(new Set(['a']), new Set(['a']))).toBe(false);
    expect(needsExpansionNotice(new Set(['a']), new Set(['a', 'b']))).toBe(true);
  });
});

describe(rowIntersectsViewport, () => {
  it('is true only for rows overlapping the viewport', () => {
    expect(rowIntersectsViewport(50, 20, 40, 100)).toBe(true);
    expect(rowIntersectsViewport(150, 20, 40, 100)).toBe(false);
    expect(rowIntersectsViewport(10, 20, 40, 100)).toBe(false);
  });
});

describe('keyboard actions', () => {
  const rows = flattenTree(tree, new Set(['a']));

  it('ArrowRight expands a collapsed branch and enters an expanded one', () => {
    expect(expandAction(rows, 2)).toStrictEqual({ kind: 'toggle', node: rows[2].node });
    expect(expandAction(rows, 0)).toStrictEqual({ kind: 'focus', index: 1 });
    expect(expandAction(rows, 1)).toStrictEqual({ kind: 'none' });
    expect(expandAction(rows, -1)).toStrictEqual({ kind: 'none' });
  });

  it('ArrowRight on an expanded branch whose child row is not next does nothing', () => {
    const expandedEmptyView = flattenTree(tree, new Set(['a2']));
    expect(expandAction(expandedEmptyView, 1)).toStrictEqual({ kind: 'none' });
  });

  it('ArrowLeft collapses an expanded branch, otherwise climbs to the parent', () => {
    expect(collapseAction(rows, 0)).toStrictEqual({ kind: 'toggle', node: rows[0].node });
    expect(collapseAction(rows, 1)).toStrictEqual({ kind: 'focus', index: 0 });
    expect(collapseAction(rows, 3)).toStrictEqual({ kind: 'none' });
    expect(collapseAction(rows, 99)).toStrictEqual({ kind: 'none' });
  });

  it('ArrowLeft with a parent missing from the view does nothing', () => {
    const orphan = [{ ...rows[1], parentId: 'ghost' }];
    expect(collapseAction(orphan, 0)).toStrictEqual({ kind: 'none' });
    expect(collapseAction([{ ...rows[1], parentId: '' }], 0)).toStrictEqual({ kind: 'none' });
  });

  it('Space toggles only a branch', () => {
    expect(toggleAction(rows, 0)).toStrictEqual({ kind: 'toggle', node: rows[0].node });
    expect(toggleAction(rows, 3)).toStrictEqual({ kind: 'none' });
    expect(toggleAction(rows, -1)).toStrictEqual({ kind: 'none' });
  });

  it('arrows clamp and start from the ends', () => {
    expect(nextFocusIndex(-1, 4)).toBe(0);
    expect(nextFocusIndex(3, 4)).toBe(3);
    expect(nextFocusIndex(0, 0)).toBe(0);
    expect(prevFocusIndex(-1, 4)).toBe(3);
    expect(prevFocusIndex(0, 4)).toBe(0);
    expect(prevFocusIndex(2, 4)).toBe(1);
  });
});

describe('typeahead', () => {
  const rows = flattenTree(tree, new Set(['a', 'a2']));

  it('accepts one printable, unmodified, non-space character', () => {
    expect(isTypeaheadKey('a', none)).toBe(true);
    expect(isTypeaheadKey(undefined, none)).toBe(false);
    expect(isTypeaheadKey('Enter', none)).toBe(false);
    expect(isTypeaheadKey(' ', none)).toBe(false);
    expect(isTypeaheadKey('a', { ...none, ctrlKey: true })).toBe(false);
    expect(isTypeaheadKey('a', { ...none, metaKey: true })).toBe(false);
    expect(isTypeaheadKey('a', { ...none, altKey: true })).toBe(false);
  });

  it('accumulates within the window and restarts after it', () => {
    const state = { buffer: '', at: 0 };
    expect(advanceTypeahead(state, 'A', 100)).toBe('a');
    expect(advanceTypeahead(state, 'v', 300)).toBe('av');
    expect(advanceTypeahead(state, 'b', 2000)).toBe('b');
  });

  it('finds the next match after the focused row and wraps', () => {
    expect(typeaheadIndex(rows, -1, 'a')).toBe(0);
    expect(typeaheadIndex(rows, 0, 'a')).toBe(1);
    expect(typeaheadIndex(rows, 3, 'a')).toBe(0);
    expect(typeaheadIndex(rows, 0, 'be')).toBe(4);
    expect(typeaheadIndex(rows, 0, 'zzz')).toBe(-1);
  });
});
