import { describe, expect, it, vi } from 'vitest';

import { handleTreeKeys, isOpenKey } from './tree-keys';
import type { TreeKeyArgs } from './tree-keys';
import type { FlatTreeRow } from './tree-select-model';

const row = (id: string, index: number, over: Partial<FlatTreeRow> = {}): FlatTreeRow => ({
  node: { id, label: id },
  depth: 0,
  hasChildren: false,
  isExpanded: false,
  childCount: 0,
  index,
  ...over,
});

const press = (key: string, rows: FlatTreeRow[], activeIndex: number) => {
  const args = {
    key,
    preventDefault: vi.fn<() => void>(),
    rows,
    activeIndex,
    setActiveIndex: vi.fn<TreeKeyArgs['setActiveIndex']>(),
    setKeyboardRing: vi.fn<TreeKeyArgs['setKeyboardRing']>(),
    toggle: vi.fn<TreeKeyArgs['toggle']>(),
    onCommit: vi.fn<TreeKeyArgs['onCommit']>(),
    onClose: vi.fn<() => void>(),
  } satisfies TreeKeyArgs;
  handleTreeKeys(args);
  return args;
};

/** The index a recorded setActiveIndex(updater) call resolves to from `prev`. */
const moved = (args: ReturnType<typeof press>, prev: number) => {
  const [[update]] = args.setActiveIndex.mock.calls;
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the recorded argument is number | updater; typeof is the narrowing
  return typeof update === 'function' ? update(prev) : update;
};

const ROWS = [
  row('a', 0, { hasChildren: true, isExpanded: false }),
  row('b', 1, { hasChildren: true, isExpanded: true }),
  row('c', 2),
];

describe(isOpenKey, () => {
  it('opens on Enter, Space and ArrowDown only', () => {
    expect(isOpenKey('Enter')).toBe(true);
    expect(isOpenKey(' ')).toBe(true);
    expect(isOpenKey('ArrowDown')).toBe(true);
    expect(isOpenKey('a')).toBe(false);
    expect(isOpenKey('')).toBe(false);
  });
});

describe(handleTreeKeys, () => {
  it('wraps ArrowDown / ArrowUp and shows the ring', () => {
    const down = press('ArrowDown', ROWS, 2);
    expect(down.preventDefault).toHaveBeenCalledWith();
    expect(down.setKeyboardRing).toHaveBeenCalledWith(true);
    expect(moved(down, 2)).toBe(0);
    expect(moved(press('ArrowUp', ROWS, 0), 0)).toBe(2);
  });

  it('keeps the index at 0 when there are no rows', () => {
    expect(moved(press('ArrowDown', [], 0), 0)).toBe(0);
    expect(moved(press('ArrowUp', [], 0), 0)).toBe(0);
    expect(moved(press('End', [], 0), 0)).toBe(0);
  });

  it('jumps with Home and End', () => {
    expect(moved(press('Home', ROWS, 2), 2)).toBe(0);
    expect(moved(press('End', ROWS, 0), 0)).toBe(2);
  });

  it('ArrowRight expands a collapsed branch, descends into an open one, and ignores leaves', () => {
    const expand = press('ArrowRight', ROWS, 0);
    expect(expand.toggle).toHaveBeenCalledWith(ROWS[0].node);
    expect(expand.setActiveIndex).not.toHaveBeenCalled();

    const descend = press('ArrowRight', ROWS, 1);
    expect(descend.toggle).not.toHaveBeenCalled();
    expect(moved(descend, 1)).toBe(2);

    const leaf = press('ArrowRight', ROWS, 2);
    expect(leaf.preventDefault).not.toHaveBeenCalled();
    expect(leaf.setKeyboardRing).not.toHaveBeenCalled();
  });

  it('ArrowRight on the last open branch only shows the ring', () => {
    const last = press('ArrowRight', [row('z', 0, { hasChildren: true, isExpanded: true })], 0);
    expect(last.preventDefault).toHaveBeenCalledWith();
    expect(last.setKeyboardRing).toHaveBeenCalledWith(true);
    expect(last.setActiveIndex).not.toHaveBeenCalled();
    expect(last.toggle).not.toHaveBeenCalled();
  });

  it('ArrowLeft collapses an expanded row and does nothing else for a collapsed one', () => {
    const collapse = press('ArrowLeft', ROWS, 1);
    expect(collapse.toggle).toHaveBeenCalledWith(ROWS[1].node);
    const flat = press('ArrowLeft', ROWS, 0);
    expect(flat.toggle).not.toHaveBeenCalled();
    expect(flat.setKeyboardRing).toHaveBeenCalledWith(true);
    expect(press('ArrowLeft', [], 0).preventDefault).not.toHaveBeenCalled();
  });

  it('Enter commits the active row; with no row it is left alone', () => {
    expect(press('Enter', ROWS, 2).onCommit).toHaveBeenCalledWith(ROWS[2].node);
    expect(press('Enter', [], 0).preventDefault).not.toHaveBeenCalled();
  });

  it('Escape closes, other keys are ignored', () => {
    const esc = press('Escape', ROWS, 0);
    expect(esc.preventDefault).toHaveBeenCalledWith();
    expect(esc.onClose).toHaveBeenCalledWith();
    expect(press('x', ROWS, 0).preventDefault).not.toHaveBeenCalled();
  });
});
