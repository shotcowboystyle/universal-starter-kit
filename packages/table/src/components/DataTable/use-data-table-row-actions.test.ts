import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useDataTableRowActions } from './use-data-table-row-actions';

interface Row {
  name: string;
  idx?: number;
}

type CellChange = NonNullable<Parameters<typeof useDataTableRowActions<Row>>[0]['onCellChange']>;

const baseRows: Row[] = [{ name: 'a' }, { name: 'b' }];

const setup = (overrides: Partial<Parameters<typeof useDataTableRowActions<Row>>[0]> = {}) => {
  const onDataChange = vi.fn<(rows: Row[]) => void>();
  const props = {
    data: baseRows,
    // oxlint-disable-next-line sonarjs/no-undefined-assignment -- the required prop's absent value is the default under test
    onCellChange: undefined,
    onDataChange,
    defaultRow: { name: 'new' },
    readOnly: false,
    disabled: false,
    isFormMode: false,
    minRows: 0,
    ...overrides,
  };
  const { result } = renderHook(() => useDataTableRowActions<Row>(props));
  return { result, onDataChange };
};

describe('useDataTableRowActions.handleCellChange', () => {
  it('writes the new value into a copy of the data', async () => {
    const { result, onDataChange } = setup();

    await act(async () => {
      await result.current.handleCellChange(1, 'name', 'z');
    });

    expect(onDataChange).toHaveBeenCalledWith([{ name: 'a' }, { name: 'z' }]);
    expect(baseRows[1]).toStrictEqual({ name: 'b' });
  });

  it.each([{ readOnly: true }, { disabled: true }])('does nothing when %o', async (state) => {
    const onCellChange = vi.fn<CellChange>();
    const { result, onDataChange } = setup({ ...state, onCellChange });

    await act(async () => {
      await result.current.handleCellChange(0, 'name', 'z');
    });

    expect(onCellChange).not.toHaveBeenCalled();
    expect(onDataChange).not.toHaveBeenCalled();
  });

  it('ignores a commit that repeats the current value', async () => {
    const onCellChange = vi.fn<CellChange>();
    const { result, onDataChange } = setup({ onCellChange });

    await act(async () => {
      await result.current.handleCellChange(0, 'name', 'a');
    });

    expect(onCellChange).not.toHaveBeenCalled();
    expect(onDataChange).not.toHaveBeenCalled();
  });

  it('reports the previous value to onCellChange and applies the change', async () => {
    const onCellChange = vi.fn<CellChange>(async () => {});
    const { result, onDataChange } = setup({ onCellChange });

    await act(async () => {
      await result.current.handleCellChange(0, 'name', 'z');
    });

    expect(onCellChange).toHaveBeenCalledWith(0, 'name', 'z', 'a');
    expect(onDataChange).toHaveBeenCalledWith([{ name: 'z' }, { name: 'b' }]);
  });

  it('drops the change when onCellChange resolves false', async () => {
    const onCellChange = vi.fn<CellChange>(async () => false);
    const { result, onDataChange } = setup({ onCellChange });

    await act(async () => {
      await result.current.handleCellChange(0, 'name', 'z');
    });

    expect(onCellChange).toHaveBeenCalledOnce();
    expect(onDataChange).not.toHaveBeenCalled();
  });

  it('only notifies onCellChange in form mode', async () => {
    const onCellChange = vi.fn<CellChange>(async () => {});
    const { result, onDataChange } = setup({ onCellChange, isFormMode: true });

    await act(async () => {
      await result.current.handleCellChange(0, 'name', 'z');
    });

    expect(onCellChange).toHaveBeenCalledOnce();
    expect(onDataChange).not.toHaveBeenCalled();
  });
});

describe('useDataTableRowActions.handleAddRow', () => {
  it('appends the default row numbered after the existing rows', () => {
    const { result, onDataChange } = setup();

    act(() => {
      result.current.handleAddRow();
    });

    expect(onDataChange).toHaveBeenCalledWith([...baseRows, { name: 'new', idx: 3 }]);
  });

  it.each([{ readOnly: true }, { disabled: true }, { maxRows: 2 }])('adds nothing when %o', (state) => {
    const { result, onDataChange } = setup(state);

    act(() => {
      result.current.handleAddRow();
    });

    expect(onDataChange).not.toHaveBeenCalled();
  });

  it.each([{}, { maxRows: 0 }, { maxRows: 3 }])('adds a row when maxRows is %o', (state) => {
    const { result, onDataChange } = setup(state);

    act(() => {
      result.current.handleAddRow();
    });

    expect(onDataChange).toHaveBeenCalledOnce();
  });

  it('does not touch data in form mode', () => {
    const { result, onDataChange } = setup({ isFormMode: true });

    act(() => {
      result.current.handleAddRow();
    });

    expect(onDataChange).not.toHaveBeenCalled();
  });
});

describe('useDataTableRowActions.handleDeleteRow', () => {
  it('removes the row at the index', () => {
    const { result, onDataChange } = setup();

    act(() => {
      result.current.handleDeleteRow(0);
    });

    expect(onDataChange).toHaveBeenCalledWith([{ name: 'b' }]);
  });

  it.each([{ readOnly: true }, { disabled: true }, { minRows: 2 }, { isFormMode: true }])(
    'removes nothing when %o',
    (state) => {
      const { result, onDataChange } = setup(state);

      act(() => {
        result.current.handleDeleteRow(0);
      });

      expect(onDataChange).not.toHaveBeenCalled();
    },
  );
});
