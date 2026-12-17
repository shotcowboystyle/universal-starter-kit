import { animationConfig } from '@repo/theme';
import { describe, expect, it, vi } from 'vitest';

import { AUTO_SCROLL_EDGE_PX, AUTO_SCROLL_MAX_SPEED } from './kanban-dnd';
import {
  boardEdgeVelocity,
  cardDomKey,
  cardOpacity,
  cardSlot,
  columnDropGeometry,
  columnGapY,
  edgeVelocity,
  gapOrigin,
  dragPropsFor,
  gestureMove,
  ghostPosition,
  isLiveDrag,
  liftSession,
  nativeDropTarget,
  nextScrollOffset,
  openGapDrag,
  outlineY,
  releaseAction,
  resolveSpringToken,
  scrollListAtEdge,
  settleSession,
  targetGapIndex,
  withinColumnBounds,
  withTarget,
} from './kanban-native-math';
import type { CardGesture, NativeDragSession } from './kanban-native-math';

const session = (over: Partial<NativeDragSession<string>> = {}): NativeDragSession<string> => ({
  item: 'a',
  itemLabel: 'A',
  sourceColumnId: 'todo',
  sourceIndex: 1,
  size: 50,
  target: { columnId: 'todo', index: 1 },
  ...over,
});

const layout = { x: 0, y: 100, width: 200, height: 400 };

describe(cardSlot, () => {
  it('rests without a drag', () => {
    expect(cardSlot({ index: 0, drag: null, isSource: false, gapIndex: null, gapY: null })).toStrictEqual({
      offset: 0,
      ghost: false,
      hidden: false,
    });
  });

  it('hides only the dragged card while settling', () => {
    const drag = session({ settling: true });
    expect(cardSlot({ index: 1, drag, isSource: true, gapIndex: 1, gapY: 50 }).hidden).toBe(true);
    expect(cardSlot({ index: 0, drag, isSource: true, gapIndex: 1, gapY: 50 }).hidden).toBe(false);
    expect(cardSlot({ index: 1, drag, isSource: false, gapIndex: 1, gapY: 50 }).hidden).toBe(false);
  });

  it('displaces siblings around the open gap', () => {
    const drag = session({ sourceColumnId: 'other', sourceIndex: 0 });
    expect(cardSlot({ index: 2, drag, isSource: false, gapIndex: 1, gapY: 50 }).offset).toBe(50);
    expect(cardSlot({ index: 0, drag, isSource: false, gapIndex: 1, gapY: 50 }).offset).toBe(0);
  });

  it('closes the origin slot behind the dragged card in its own column', () => {
    const drag = session({ sourceIndex: 0 });
    expect(cardSlot({ index: 1, drag, isSource: true, gapIndex: 2, gapY: 100 }).offset).toBe(-50);
  });

  it('shows the dragged card as a ghost in its gap, or hides it outside any gap', () => {
    const drag = session();
    expect(cardSlot({ index: 1, drag, isSource: true, gapIndex: 2, gapY: 100 })).toStrictEqual({
      offset: 50,
      ghost: true,
      hidden: false,
    });
    expect(cardSlot({ index: 1, drag, isSource: true, gapIndex: null, gapY: null }).hidden).toBe(true);
  });
});

describe(cardOpacity, () => {
  it('is 0 hidden, dimmed ghost, 1 otherwise', () => {
    expect(cardOpacity({ hidden: true, ghost: true })).toBe(0);
    expect(cardOpacity({ hidden: false, ghost: true })).toBeLessThan(1);
    expect(cardOpacity({ hidden: false, ghost: false })).toBe(1);
  });
});

describe(targetGapIndex, () => {
  it('is the target index only for a live drag aimed at the column', () => {
    expect(targetGapIndex(session(), 'todo')).toBe(1);
    expect(targetGapIndex(session(), 'done')).toBeNull();
    expect(targetGapIndex(session({ settling: true }), 'todo')).toBeNull();
    expect(targetGapIndex(null, 'todo')).toBeNull();
  });
});

describe(openGapDrag, () => {
  it('opens a slot outline only in a non-source column during a live drag', () => {
    const drag = session();
    expect(openGapDrag(drag, 0, false)).toBe(drag);
    expect(openGapDrag(drag, 0, true)).toBeNull();
    expect(openGapDrag(drag, null, false)).toBeNull();
    expect(openGapDrag(null, 0, false)).toBeNull();
    expect(openGapDrag(session({ settling: true }), 0, false)).toBeNull();
  });
});

describe(columnGapY, () => {
  it('positions the gap on uniform slots', () => {
    expect(columnGapY(session(), 2, false, 3)).toBe(100);
    expect(columnGapY(session(), null, false, 3)).toBeNull();
    expect(columnGapY(null, 1, false, 3)).toBeNull();
  });

  it('accounts for the lifted source card in its own column', () => {
    expect(columnGapY(session({ sourceIndex: 0 }), 1, true, 3)).toBe(50);
  });
});

describe(withTarget, () => {
  it('replaces a moved target only', () => {
    const prev = session();
    expect(withTarget(prev, { columnId: 'done', index: 0 })?.target).toStrictEqual({ columnId: 'done', index: 0 });
    expect(withTarget(prev, { columnId: 'todo', index: 1 })).toBe(prev);
    expect(withTarget(null, { columnId: 'done', index: 0 })).toBeNull();
    const settling = session({ settling: true });
    expect(withTarget(settling, { columnId: 'done', index: 0 })).toBe(settling);
  });
});

describe(settleSession, () => {
  it('settles at the target when committing and at the origin otherwise', () => {
    const moved = session({ target: { columnId: 'done', index: 2 } });
    expect(settleSession(moved, true)).toMatchObject({ settling: true, target: { columnId: 'done', index: 2 } });
    expect(settleSession(moved, false)).toMatchObject({ settling: true, target: { columnId: 'todo', index: 1 } });
  });
});

describe(liftSession, () => {
  it('targets the card own slot', () => {
    const gesture: CardGesture<string> = {
      item: 'a',
      columnId: 'todo',
      index: 3,
      startX: 0,
      startY: 0,
      lifted: false,
      timer: null,
    };
    expect(liftSession(gesture, 'A', 60)).toStrictEqual({
      item: 'a',
      itemLabel: 'A',
      sourceColumnId: 'todo',
      sourceIndex: 3,
      size: 60,
      target: { columnId: 'todo', index: 3 },
    });
  });
});

describe(gestureMove, () => {
  const base = { startX: 10, startY: 10 };

  it('drags once lifted, scrolls on early travel, waits otherwise', () => {
    expect(gestureMove({ ...base, lifted: true }, 500, 500)).toBe('drag');
    expect(gestureMove({ ...base, lifted: false }, 10, 30)).toBe('scroll');
    expect(gestureMove({ ...base, lifted: false }, 11, 11)).toBe('wait');
  });
});

describe(ghostPosition, () => {
  it('centres the card on the finger inside the container', () => {
    expect(ghostPosition({ x: 300, y: 400 }, { x: 20, y: 40 }, 100, 60)).toStrictEqual({ x: 230, y: 330 });
  });
});

describe(withinColumnBounds, () => {
  it('allows a header strip above the column', () => {
    expect(withinColumnBounds(layout, 100, 300)).toBe(true);
    expect(withinColumnBounds(layout, 100, 70)).toBe(true);
    expect(withinColumnBounds(layout, 100, 50)).toBe(false);
    expect(withinColumnBounds(layout, 250, 300)).toBe(false);
    expect(withinColumnBounds(layout, 100, 600)).toBe(false);
    expect(withinColumnBounds(layout, -1, 300)).toBe(false);
  });
});

describe(nativeDropTarget, () => {
  const probes = [
    { columnId: 'unmeasured', layout: null, scrollOffset: 0, itemCount: 3 },
    { columnId: 'todo', layout, scrollOffset: 0, itemCount: 3 },
    { columnId: 'done', layout: { ...layout, x: 300 }, scrollOffset: 100, itemCount: 2 },
  ];

  it('inserts by uniform slot inside the hovered column', () => {
    expect(nativeDropTarget(probes, 100, 100 + 120, session())).toStrictEqual({ columnId: 'todo', index: 2 });
  });

  it('adds the column scroll offset', () => {
    expect(nativeDropTarget(probes, 350, 100, session())).toStrictEqual({ columnId: 'done', index: 2 });
  });

  it('falls back to the origin slot outside every column', () => {
    expect(nativeDropTarget(probes, 900, 900, session())).toStrictEqual({ columnId: 'todo', index: 1 });
  });
});

describe(gapOrigin, () => {
  it('is null before measurement', () => {
    expect(gapOrigin(session(), null, 0, 3, { x: 0, y: 0 })).toBeNull();
  });

  it('is container-relative and scroll-corrected', () => {
    const origin = gapOrigin(session({ target: { columnId: 'done', index: 1 } }), layout, 20, 3, { x: 10, y: 40 });
    expect(origin).toStrictEqual({ x: -10, y: 100 - 40 + 50 - 20 });
  });
});

describe(edgeVelocity, () => {
  it('ramps near edges and is idle in the middle', () => {
    expect(edgeVelocity(0, 600, 300)).toBe(0);
    expect(edgeVelocity(0, 600, 0)).toBe(-AUTO_SCROLL_MAX_SPEED);
    expect(edgeVelocity(0, 600, 600)).toBe(AUTO_SCROLL_MAX_SPEED);
    expect(edgeVelocity(0, 600, AUTO_SCROLL_EDGE_PX / 2)).toBeLessThan(0);
  });
});

describe(nextScrollOffset, () => {
  it('never goes below the start', () => {
    expect(nextScrollOffset(10, -50)).toBe(0);
    expect(nextScrollOffset(10, 5)).toBe(15);
  });
});

describe(resolveSpringToken, () => {
  it('keeps a spring token, defaults other transitions to quick, and is null when animation is off', () => {
    const [token] = Object.keys(animationConfig);
    expect(resolveSpringToken(token)).toBe(token);
    expect(resolveSpringToken('someCustomTransition')).toBe('quick');
    expect(resolveSpringToken('')).toBeNull();
    expect(resolveSpringToken(new Map<string, string>().get('transition'))).toBeNull();
  });
});

describe(scrollListAtEdge, () => {
  const listAt = (scrollOffset: number) => {
    const scrollToOffset = vi.fn<(params: { offset: number; animated: boolean }) => void>();
    return { handle: { layout, scrollOffset, list: { scrollToOffset } }, scrollToOffset };
  };
  const nearTop = layout.y + 1;
  const middle = layout.y + layout.height / 2;

  it('scrolls the list up near its top edge', () => {
    const { handle, scrollToOffset } = listAt(100);
    expect(scrollListAtEdge(handle, nearTop)).toBe(true);
    expect(handle.scrollOffset).toBeLessThan(100);
    expect(scrollToOffset).toHaveBeenCalledWith({ offset: handle.scrollOffset, animated: false });
  });

  it('leaves the list alone away from the edges', () => {
    const { handle, scrollToOffset } = listAt(100);
    expect(scrollListAtEdge(handle, middle)).toBe(false);
    expect(handle.scrollOffset).toBe(100);
    expect(scrollToOffset).not.toHaveBeenCalled();
  });

  it('does nothing before the column is measured or mounted', () => {
    const { handle } = listAt(0);
    expect(scrollListAtEdge(new Map<string, typeof handle>().get('missing'), nearTop)).toBe(false);
    expect(scrollListAtEdge({ ...handle, layout: null }, nearTop)).toBe(false);
    expect(scrollListAtEdge({ ...handle, list: null }, nearTop)).toBe(false);
  });
});

describe(boardEdgeVelocity, () => {
  it('is zero until the board layout is known', () => {
    expect(boardEdgeVelocity(null, 5)).toBe(0);
  });

  it('ramps up near the left edge', () => {
    expect(boardEdgeVelocity({ x: 0, width: 600 }, 1)).toBeLessThan(0);
  });
});

describe(releaseAction, () => {
  it('does nothing without a press', () => {
    expect(releaseAction(null, false)).toBe('none');
  });

  it('drops a lifted card even right after another drop', () => {
    expect(releaseAction({ lifted: true }, true)).toBe('drop');
  });

  it('selects on a short tap unless a drop just ended', () => {
    expect(releaseAction({ lifted: false }, false)).toBe('select');
    expect(releaseAction({ lifted: false }, true)).toBe('none');
  });
});

describe(columnDropGeometry, () => {
  const dragging = session({ sourceColumnId: 'todo', sourceIndex: 1, target: { columnId: 'done', index: 0 } });

  it('describes a column with no drag as closed', () => {
    expect(columnDropGeometry(null, 'todo', 3)).toStrictEqual({
      isSource: false,
      gapIndex: null,
      slotDrag: null,
      gapY: null,
    });
  });

  it('opens a gap and slot outline in the target column', () => {
    const target = columnDropGeometry(dragging, 'done', 2);
    expect(target).toMatchObject({ isSource: false, gapIndex: 0, slotDrag: dragging });
    expect(target.gapY).not.toBeNull();
  });

  it('keeps the source column gap inside its own cards', () => {
    expect(columnDropGeometry(session(), 'todo', 3)).toMatchObject({ isSource: true, gapIndex: 1, slotDrag: null });
  });
});

describe(isLiveDrag, () => {
  it('is true only while a drag is carried, not once it settles', () => {
    expect(isLiveDrag(null)).toBe(false);
    expect(isLiveDrag(session({ settling: true }))).toBe(false);
    expect(isLiveDrag(session())).toBe(true);
  });
});

const getProps = (item: string, columnId: string, index: number) => ({ tag: `${item}-${columnId}-${index}` });

describe(dragPropsFor, () => {
  it('asks the getter for the card props', () => {
    expect(dragPropsFor(getProps, 'a', 'todo', 2)).toStrictEqual({ tag: 'a-todo-2' });
  });

  it('is empty when dragging is not enabled', () => {
    expect(dragPropsFor(new Map<string, typeof getProps>().get('none'), 'a', 'todo', 2)).toStrictEqual({});
  });
});

describe(cardDomKey, () => {
  it('prefers the caller key, else the column position', () => {
    expect(cardDomKey((item: string) => `id-${item}`, 'todo', 'a', 3)).toBe('id-a');
    expect(cardDomKey(new Map<string, (item: string, index: number) => string>().get('none'), 'todo', 'a', 3)).toBe(
      'todo-3',
    );
  });
});

describe(outlineY, () => {
  it('offsets the gap by the list scroll, and sits at the top without a gap', () => {
    expect(outlineY(120, 40)).toBe(80);
    expect(outlineY(null, 40)).toBe(-40);
  });
});
