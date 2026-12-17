/**
 * The native grid layout (index.native.tsx → native-grid.tsx): header, body,
 * footer, and the row chrome columns. The suite runs on web, so FlashList is
 * stubbed as a plain list and the native module renders through
 * react-native-web.
 */

import { renderWithProviders } from '@repo/test-utils';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DataTableColumn } from '../../types';

// oxlint-disable-next-line vitest/prefer-import-in-mock -- the stub FlashList is a function component; the typed import() form demands the real class component type
vi.mock('@shopify/flash-list', () => ({
  FlashList: ({
    data,
    renderItem,
    keyExtractor,
  }: {
    data: Person[];
    renderItem: (info: { item: Person; index: number }) => ReactNode;
    keyExtractor: (item: Person, index: number) => string;
  }) => (
    <div data-testid="flash-list">
      {data.map((item, index) => (
        <Fragment key={keyExtractor(item, index)}>{renderItem({ item, index })}</Fragment>
      ))}
    </div>
  ),
}));

const { DataTable } = await import('./index.native');

interface Person {
  id: number;
  name: string;
  subRows?: Person[];
}

const people: Person[] = [
  { id: 1, name: 'Ada', subRows: [{ id: 11, name: 'Ada Jr' }] },
  { id: 2, name: 'Grace' },
  { id: 3, name: 'Edsger' },
];

const columns: DataTableColumn<Person>[] = [
  { accessorKey: 'name', header: 'Name', footer: () => 'Total', size: 140 },
  { accessorKey: 'id', header: 'ID' },
];

const renderGrid = (props: Partial<Parameters<typeof DataTable<Person>>[0]> = {}) =>
  renderWithProviders(
    <DataTable<Person>
      data={people}
      columns={columns}
      layout="table"
      enablePagination={false}
      {...props}
    />,
  );

describe('native DataTable grid', () => {
  afterEach(cleanup);

  it('renders the headers, a body row per record, and the footer', () => {
    renderGrid();
    expect(screen.getByText('Name')).toBeTruthy();
    expect(screen.getByText('ID')).toBeTruthy();
    expect(screen.getByText('Ada')).toBeTruthy();
    expect(screen.getByText('Grace')).toBeTruthy();
    expect(screen.getByText('Total')).toBeTruthy();
  });

  it('shows the empty state when there is nothing to show', () => {
    renderGrid({ data: [] });
    expect(screen.getByText('No data available')).toBeTruthy();
  });

  it('sorts from the header press and reports the direction as aria-sort', () => {
    const { container } = renderGrid();
    const header = () => container.querySelector('#name-header');
    expect(header()?.getAttribute('aria-sort')).toBe('none');
    fireEvent.click(screen.getByText('Name'));
    expect(header()?.getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(screen.getByText('Name'));
    expect(header()?.getAttribute('aria-sort')).toBe('descending');
  });

  it('numbers the rows and adds a leading header cell', () => {
    renderGrid({ showRowNumbers: true });
    expect(screen.getByText('#')).toBeTruthy();
    // the row-number cell and the id cell both read "3"
    expect(screen.getAllByText('3')).toHaveLength(2);
  });

  it('expands a row that has sub-rows from its caret', () => {
    renderGrid({ enableRowExpansion: true });
    expect(screen.queryByText('Ada Jr')).toBeNull();
    fireEvent.click(screen.getByLabelText('Expand row 1'));
    expect(screen.getByText('Ada Jr')).toBeTruthy();
    expect(screen.getByLabelText('Collapse row 1')).toBeTruthy();
  });

  it('does not expand while disabled', () => {
    renderGrid({ enableRowExpansion: true, disabled: true });
    fireEvent.click(screen.getByLabelText('Expand row 1'));
    expect(screen.queryByText('Ada Jr')).toBeNull();
  });

  it('deletes a row through the trailing delete column', () => {
    const onDataChange = vi.fn<(rows: Person[]) => void>();
    renderGrid({ showDeleteRow: true, onDataChange });
    fireEvent.click(screen.getByLabelText('Delete row 2'));
    expect(onDataChange).toHaveBeenCalledOnce();
    expect(onDataChange.mock.calls[0]?.[0].map((person) => person.name)).toStrictEqual(['Ada', 'Edsger']);
  });

  it('keeps the delete column out while read-only', () => {
    renderGrid({ showDeleteRow: true, readOnly: true });
    expect(screen.queryByLabelText('Delete row 2')).toBeNull();
  });

  it('draws the rows through the list when virtualized', () => {
    renderGrid({ enableVirtualization: true, virtualizationHeight: 300 });
    const list = screen.getByTestId('flash-list');
    expect(within(list).getByText('Grace')).toBeTruthy();
  });

  it('sizes the columns live when resizing is on', () => {
    renderGrid({ enableColumnResizing: true });
    expect(screen.getByText('Edsger')).toBeTruthy();
  });

  it('offers a pin control per header when pinning is on', () => {
    renderGrid({ enableColumnPinning: true });
    expect(screen.getAllByRole('button', { name: /pin/iu }).length).toBeGreaterThan(0);
  });

  it('presses a row through its press handler', () => {
    const onRowPress = vi.fn<(row: Person, index: number) => void>();
    renderGrid({ onRowPress });
    const [firstRow] = screen.getAllByRole('button', { name: 'Ada' });
    fireEvent.click(firstRow as Element);
    expect(onRowPress).toHaveBeenCalledWith(people[0], 0);
  });
});
