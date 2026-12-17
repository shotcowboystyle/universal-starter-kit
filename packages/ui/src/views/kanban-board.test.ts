import { describe, expect, it, vi } from 'vitest';

import { dropPlacement, pointerOverlayPos, settleOf } from './kanban-board';
import type { DragSession } from './kanban-board';

const session: DragSession<string> = {
  mode: 'pointer',
  item: 'card',
  itemKey: 'k1',
  itemLabel: 'Card',
  sourceColumnId: 'todo',
  sourceIndex: 0,
  size: 60,
  width: 200,
  height: 50,
  target: { columnId: 'done', index: 2 },
};

const onCardMove = vi.fn<() => void>();
const moved = { commit: true, from: { columnId: 'todo', index: 0 }, to: { columnId: 'done', index: 2 } };

describe(dropPlacement, () => {
  it('settles a committed cross-column drop on the target gap', () => {
    const result = dropPlacement(true, moved, { onCardMove });
    expect(result).toStrictEqual({ canCommit: true, place: moved.to });
  });

  it('settles back on the origin when the drop is cancelled', () => {
    const result = dropPlacement(false, moved, { onCardMove });
    expect(result).toStrictEqual({ canCommit: false, place: moved.from });
  });

  it('settles back on the origin when nobody handles the move', () => {
    expect(dropPlacement(true, moved, {})).toStrictEqual({ canCommit: false, place: moved.from });
  });
});

describe(settleOf, () => {
  it('carries the card chrome to the destination', () => {
    expect(settleOf(session, { x: 10, y: 20 })).toStrictEqual({
      item: 'card',
      itemKey: 'k1',
      width: 200,
      height: 50,
      to: { x: 10, y: 20 },
    });
  });

  it('is null when the destination is not on screen', () => {
    expect(settleOf(session, null)).toBeNull();
  });
});

describe(pointerOverlayPos, () => {
  const pointer = { x: 300, y: 200 };
  const grab = { x: 20, y: 10 };

  it('keeps the grabbed point under the pointer, relative to the board', () => {
    expect(pointerOverlayPos({ left: 100, top: 50 }, pointer, grab)).toStrictEqual({ x: 180, y: 140 });
  });

  it('falls back to page coordinates before the board is measured', () => {
    const unmeasured = new Map<string, { left: number; top: number }>().get('board');
    expect(pointerOverlayPos(unmeasured, pointer, grab)).toStrictEqual({ x: 280, y: 190 });
  });
});
