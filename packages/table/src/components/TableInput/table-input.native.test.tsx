/**
 * The native TableInput (FlashList rows): loading skeleton, empty state, row
 * numbers, delete and add-row. The suite runs on web, so FlashList is stubbed
 * as a plain list and the native module is rendered through react-native-web.
 */

import { renderWithProviders } from '@repo/test-utils';
import { fireEvent, screen } from '@testing-library/react';
import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DataTableColumn, DataTableData } from '../../types';

// oxlint-disable-next-line vitest/prefer-import-in-mock -- the stub FlashList is a function component; the typed import() form demands the real class component type
vi.mock('@shopify/flash-list', () => ({
  FlashList: ({
    data,
    renderItem,
    keyExtractor,
  }: {
    data: Row[];
    renderItem: (info: { item: Row; index: number }) => ReactNode;
    keyExtractor: (item: Row, index: number) => string;
  }) => (
    <>
      {data.map((item, index) => (
        <Fragment key={keyExtractor(item, index)}>{renderItem({ item, index })}</Fragment>
      ))}
    </>
  ),
}));

const { TableInput } = await import('./index.native');

interface Row extends DataTableData {
  id: string;
  item: string;
}

const rows: Row[] = [
  { id: 'row-a', item: 'Bracket' },
  { id: 'row-b', item: 'Bolts' },
];

const columns: DataTableColumn<Row>[] = [{ accessorKey: 'item', header: 'Item', field: 'input' }];

const renderInput = (props: Partial<Parameters<typeof TableInput<Row>>[0]> = {}) => {
  const onChange = vi.fn<(next: Row[]) => void>();
  const view = renderWithProviders(
    <TableInput<Row>
      data={rows}
      onChange={onChange}
      columns={columns}
      {...props}
    />,
  );
  return { onChange, ...view };
};

describe('native TableInput', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the header, row numbers, and one editable cell per row', () => {
    renderInput({ showRowNumbers: true });
    expect(screen.getByText('Item')).toBeTruthy();
    expect(screen.getByText('#')).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByDisplayValue('Bracket')).toBeTruthy();
    expect(screen.getByDisplayValue('Bolts')).toBeTruthy();
  });

  it('shows the empty message when there are no rows', () => {
    renderInput({ data: [], emptyMessage: 'Nothing here' });
    expect(screen.getByText('Nothing here')).toBeTruthy();
  });

  it('holds the grid busy while loading: no rows, no empty message, no add row', () => {
    const { container } = renderInput({
      skeleton: true,
      showRowNumbers: true,
      showDeleteRow: true,
      showAddRow: true,
      emptyMessage: 'Nothing here',
    });
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByDisplayValue('Bracket')).toBeNull();
    expect(screen.queryByText('Nothing here')).toBeNull();
    expect(screen.queryByText('Add Row')).toBeNull();
    expect(screen.getByText('Item')).toBeTruthy();
  });

  it('deletes the pressed row', () => {
    const { onChange } = renderInput({ showDeleteRow: true });
    fireEvent.click(screen.getByLabelText('Delete row 1'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith([rows[1]]);
  });

  it('hides delete and add controls when read-only', () => {
    renderInput({ showDeleteRow: true, showAddRow: true, readOnly: true });
    expect(screen.queryByLabelText('Delete row 1')).toBeNull();
    expect(screen.queryByText('Add Row')).toBeNull();
  });

  it('appends a row from the add-row button', () => {
    const { onChange } = renderInput({ showAddRow: true });
    fireEvent.click(screen.getByText('Add Row'));
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.calls[0]?.[0]).toHaveLength(3);
  });
});
