import type { Table } from '@tanstack/react-table';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useDataTableKeyboard } from './use-data-table-keyboard';

const tableWithRows = (count: number) =>
  // SAFETY: the hook only reads getRowModel().rows
  ({ getRowModel: () => ({ rows: Array.from({ length: count }, (_, id) => ({ id })) }) }) as unknown as Table<unknown>;

const renderKeyboard = (enabled: boolean, rowCount: number) =>
  renderHook(() => useDataTableKeyboard({ table: tableWithRows(rowCount), enabled }));

describe('useDataTableKeyboard handleContainerClick', () => {
  it('focuses the container and lands on the first row when nothing is focused', () => {
    const { result } = renderKeyboard(true, 3);
    const focus = vi.fn<() => void>();
    result.current.containerRef.current = Object.assign(document.createElement('div'), { focus });

    act(() => {
      result.current.handleContainerClick();
    });

    expect(focus).toHaveBeenCalledOnce();
    expect(result.current.focusedRowIndex).toBe(0);
  });

  it('keeps the focused row when one is already focused', () => {
    const { result } = renderKeyboard(true, 3);
    result.current.containerRef.current = document.createElement('div');
    act(() => {
      result.current.setFocusedRowIndex(2);
    });

    act(() => {
      result.current.handleContainerClick();
    });

    expect(result.current.focusedRowIndex).toBe(2);
  });

  it('does nothing when navigation is disabled', () => {
    const { result } = renderKeyboard(false, 3);
    const focus = vi.fn<() => void>();
    result.current.containerRef.current = Object.assign(document.createElement('div'), { focus });

    act(() => {
      result.current.handleContainerClick();
    });

    expect(focus).not.toHaveBeenCalled();
    expect(result.current.focusedRowIndex).toBe(-1);
  });
});
