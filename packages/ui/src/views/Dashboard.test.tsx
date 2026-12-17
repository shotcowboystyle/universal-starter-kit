import { renderWithProviders } from '@repo/test-utils';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Dashboard, ListCard, ProgressCard, ShortcutCard, aggregateData } from './Dashboard';
import type { DashboardWidget } from './Dashboard';

describe('Dashboard widgets', () => {
  it('ProgressCard clamps the percent label and honors an explicit max', () => {
    renderWithProviders(<ProgressCard config={{ id: 'p', title: 'Quota', value: 50, max: 200 }} />);
    expect(screen.getByText('Quota')).toBeInTheDocument();
    expect(screen.getByText(/25/u)).toBeInTheDocument();
  });

  it('ProgressCard falls back to max 100 for a non-positive max and clamps overflow to 100%', () => {
    renderWithProviders(<ProgressCard config={{ id: 'p', title: 'Over', value: 500, max: 0 }} />);
    expect(screen.getByText(/100/u)).toBeInTheDocument();
  });

  it('ProgressCard shows the raw number when format is number', () => {
    renderWithProviders(<ProgressCard config={{ id: 'p', title: 'Count', value: 1234, format: 'number' }} />);
    expect(screen.getByText('1,234')).toBeInTheDocument();
  });

  it('ShortcutCard renders its count pill and fires onClick', () => {
    const onClick = vi.fn<() => void>();
    renderWithProviders(<ShortcutCard config={{ id: 's', title: 'Inbox', count: 7, onClick }} />);
    expect(screen.getByText('7')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('ShortcutCard omits the count pill for an empty count and is not a button without onClick', () => {
    renderWithProviders(<ShortcutCard config={{ id: 's', title: 'Inbox', count: '' }} />);
    expect(screen.getByText('Inbox')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('ListCard renders items, meta, and only clickable rows act as buttons', () => {
    const onClick = vi.fn<() => void>();
    renderWithProviders(
      <ListCard
        config={{
          id: 'l',
          title: 'Recent',
          items: [
            { id: 'a', label: 'Alpha', meta: 'today', onClick },
            { id: 'b', label: 'Beta' },
          ],
        }}
      />,
    );
    expect(screen.getByText('today')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('Dashboard renders every default widget type and the custom escape hatch', () => {
    const widgets: DashboardWidget[] = [
      { id: 'k', type: 'kpi', kpiConfig: { id: 'k', title: 'KPI title', value: 'n/a' } },
      {
        id: 'c',
        type: 'chart',
        chartConfig: { id: 'c', title: 'Chart title', type: 'bar', data: [{ label: 'A', value: 1 }] },
      },
      { id: 'p', type: 'progress', progressConfig: { id: 'p', title: 'Progress title', value: 10 } },
      { id: 's', type: 'shortcut', shortcutConfig: { id: 's', title: 'Shortcut title' } },
      { id: 'l', type: 'list', listConfig: { id: 'l', title: 'List title', items: [] } },
      { id: 'x', type: 'custom', content: <span>custom body</span> },
      { id: 'empty', type: 'kpi' },
    ];
    renderWithProviders(
      <Dashboard
        widgets={widgets}
        description="About this board"
      />,
    );
    for (const text of ['KPI title', 'Chart title', 'Progress title', 'Shortcut title', 'List title', 'custom body']) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.getByText('About this board')).toBeInTheDocument();
  });

  it('Dashboard prefers renderWidget over the default renderer', () => {
    renderWithProviders(
      <Dashboard
        widgets={[{ id: 'k', type: 'kpi', colSpan: 9 }]}
        columns={2}
        renderWidget={(widget) => <span>{`custom ${widget.id}`}</span>}
      />,
    );
    expect(screen.getByText('custom k')).toBeInTheDocument();
  });
});

describe('aggregateData helper', () => {
  const rows = [
    { team: 'a', hours: 2 },
    { team: 'a', hours: 4 },
    { team: 'b', hours: Number.NaN },
  ];

  it('counts rows per group by default', () => {
    expect(aggregateData(rows, 'team', 'hours')).toStrictEqual([
      { label: 'a', value: 2 },
      { label: 'b', value: 1 },
    ]);
  });

  it('sums values, treating non-numeric values as 0', () => {
    expect(aggregateData(rows, 'team', 'hours', 'sum')).toStrictEqual([
      { label: 'a', value: 6 },
      { label: 'b', value: 0 },
    ]);
  });

  it('averages values per group', () => {
    expect(aggregateData(rows, 'team', 'hours', 'avg')).toStrictEqual([
      { label: 'a', value: 3 },
      { label: 'b', value: 0 },
    ]);
  });
});
