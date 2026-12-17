import { describe, expect, it, vi } from 'vitest';

import { appendRowHandler, removeRowHandler } from './form-row-handlers';
import type { RowLimits } from './form-row-handlers';

interface Row {
  id: number;
  name?: string;
  idx?: number;
}

const open: RowLimits = { readOnly: false, disabled: false, minRows: 0 };
const rows: Row[] = [{ id: 1 }, { id: 2 }];

describe(appendRowHandler, () => {
  it('appends the default row template with the next idx', () => {
    const setRows = vi.fn<(next: Row[]) => void>();
    appendRowHandler(rows, setRows, { name: 'new' }, open)();
    expect(setRows).toHaveBeenCalledExactlyOnceWith([...rows, { name: 'new', idx: 3 }]);
  });

  it('appends a bare idx row without a template', () => {
    const setRows = vi.fn<(next: Row[]) => void>();
    appendRowHandler(rows, setRows, undefined, open)();
    expect(setRows).toHaveBeenCalledExactlyOnceWith([...rows, { idx: 3 }]);
  });

  it.each([
    ['read-only', { ...open, readOnly: true }],
    ['disabled', { ...open, disabled: true }],
    ['at maxRows', { ...open, maxRows: 2 }],
  ])('does nothing when %s', (_name, limits) => {
    const setRows = vi.fn<(next: Row[]) => void>();
    appendRowHandler(rows, setRows, undefined, limits)();
    expect(setRows).not.toHaveBeenCalled();
  });

  it('treats maxRows 0 as unbounded', () => {
    const setRows = vi.fn<(next: Row[]) => void>();
    appendRowHandler(rows, setRows, undefined, { ...open, maxRows: 0 })();
    expect(setRows).toHaveBeenCalledOnce();
  });
});

describe(removeRowHandler, () => {
  it('removes the row at the index', () => {
    const setRows = vi.fn<(next: Row[]) => void>();
    removeRowHandler(rows, setRows, open)(0);
    expect(setRows).toHaveBeenCalledExactlyOnceWith([{ id: 2 }]);
  });

  it.each([
    ['read-only', { ...open, readOnly: true }],
    ['disabled', { ...open, disabled: true }],
    ['at minRows', { ...open, minRows: 2 }],
  ])('does nothing when %s', (_name, limits) => {
    const setRows = vi.fn<(next: Row[]) => void>();
    removeRowHandler(rows, setRows, limits)(0);
    expect(setRows).not.toHaveBeenCalled();
  });
});
