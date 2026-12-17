import { renderWithProviders } from '@repo/test-utils';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ReportBuilder } from './ReportBuilder';
import type { ReportBuilderProps } from './ReportBuilder';

const columns = [
  { fieldname: 'name', label: 'Name', fieldtype: 'Data', enabled: true },
  { fieldname: 'status', label: 'Status', fieldtype: 'Select', enabled: true },
  { fieldname: 'amount', label: 'Amount', fieldtype: 'Int', enabled: true },
];

const data = [
  { name: 'Alpha', status: 'Open', amount: 10 },
  { name: 'Bravo', status: 'Open', amount: 20 },
  { name: 'Charlie', status: 'Closed', amount: 5 },
];

const groupBy: ReportBuilderProps['groupBy'] = { field: 'status', aggregation: 'sum', aggregationField: 'amount' };

const groupHeaders = () => screen.getAllByRole('row').filter((row) => row.hasAttribute('aria-expanded'));

describe('ReportBuilder grouping', () => {
  afterEach(cleanup);

  it('renders one header per group with its record count and aggregate', () => {
    renderWithProviders(
      <ReportBuilder
        columns={columns}
        data={data}
        groupBy={groupBy}
      />,
    );
    const [open, closed] = groupHeaders();
    expect(open).toHaveTextContent('Status: Open');
    expect(open).toHaveTextContent('(2 records)');
    expect(closed).toHaveTextContent('Status: Closed');
    expect(closed).toHaveTextContent('(1 record)');
  });

  it('falls back to the field name when the group column is not listed', () => {
    renderWithProviders(
      <ReportBuilder
        columns={columns.filter((column) => column.fieldname !== 'status')}
        data={data}
        groupBy={groupBy}
      />,
    );
    expect(groupHeaders()[0]).toHaveTextContent('status: Open');
  });

  it('collapses and re-expands a group when its header is pressed', () => {
    renderWithProviders(
      <ReportBuilder
        columns={columns}
        data={data}
        groupBy={groupBy}
      />,
    );
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    fireEvent.click(groupHeaders()[0]);
    expect(groupHeaders()[0]).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Alpha')).toBeNull();
    expect(screen.getByText('Charlie')).toBeInTheDocument();
    fireEvent.click(groupHeaders()[0]);
    expect(groupHeaders()[0]).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Alpha')).toBeInTheDocument();
  });

  it('collapses the last group too, keeping every header', () => {
    renderWithProviders(
      <ReportBuilder
        columns={columns}
        data={data}
        groupBy={groupBy}
      />,
    );
    fireEvent.click(groupHeaders()[1]);
    expect(screen.queryByText('Charlie')).toBeNull();
    expect(groupHeaders()).toHaveLength(2);
  });
});

describe('ReportBuilder rows', () => {
  afterEach(cleanup);

  it('reports the pressed row and its index', () => {
    const onRowPress = vi.fn<NonNullable<ReportBuilderProps['onRowPress']>>();
    renderWithProviders(
      <ReportBuilder
        columns={columns}
        data={data}
        onRowPress={onRowPress}
      />,
    );
    fireEvent.click(screen.getByText('Bravo'));
    expect(onRowPress).toHaveBeenCalledWith(data[1], 1);
  });

  it('shows the totals strip with the row summary', () => {
    renderWithProviders(
      <ReportBuilder
        columns={columns}
        data={data}
      />,
    );
    expect(screen.getByText('Totals')).toBeInTheDocument();
    expect(screen.getByText(/row\(s\)/u)).toBeInTheDocument();
  });

  it('cycles the sort on a header press', () => {
    renderWithProviders(
      <ReportBuilder
        columns={columns}
        data={data}
      />,
    );
    const nameHeader = screen.getByText('Name').closest('[aria-sort]');
    expect(nameHeader).toHaveAttribute('aria-sort', 'none');
    fireEvent.click(screen.getByText('Name'));
    expect(nameHeader).toHaveAttribute('aria-sort', 'ascending');
    fireEvent.click(screen.getByText('Name'));
    expect(nameHeader).toHaveAttribute('aria-sort', 'descending');
  });
});
