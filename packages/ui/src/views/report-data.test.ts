import { describe, expect, it } from 'vitest';

import {
  aggregateRows,
  aggregationFieldLabel,
  buildFocusItems,
  compareValues,
  exportRows,
  focusItemAt,
  formatCellValue,
  groupAggregationLabel,
  groupByForAggregation,
  groupByForField,
  groupKeyToToggle,
  groupRows,
  nextSort,
  sortRows,
  toggledSet,
} from './report-data';
import type { GroupByConfig, ReportColumn, ReportRow } from './report-data';

const rows: ReportRow[] = [
  { name: 'a', team: 'x', amount: 10 },
  { name: 'b', team: 'y', amount: 30 },
  { name: 'c', team: 'x', amount: 20 },
  { name: 'd', amount: 5 },
];

const columns: ReportColumn[] = [
  { fieldname: 'name', label: 'Name', fieldtype: 'Data', enabled: true },
  { fieldname: 'team', label: 'Team', fieldtype: 'Data', enabled: true },
  { fieldname: 'amount', label: 'Amount', fieldtype: 'Float', enabled: true },
];

const groupBy = (aggregation: GroupByConfig['aggregation'], aggregationField?: string): GroupByConfig => ({
  field: 'team',
  aggregation,
  aggregationField,
});

describe(formatCellValue, () => {
  it('renders empty values as a dash', () => {
    expect(formatCellValue(null, 'Data')).toBe('—');
    expect(formatCellValue(undefined, 'Int')).toBe('—');
  });

  it('renders booleans as Yes / No whatever the field type', () => {
    expect(formatCellValue(true, 'Data')).toBe('Yes');
    expect(formatCellValue(false, 'Check')).toBe('No');
  });

  it('formats Check values as Yes / No', () => {
    expect(formatCellValue(1, 'Check')).toBe('Yes');
    expect(formatCellValue(0, 'Check')).toBe('No');
  });

  it('formats numeric field types with their precision', () => {
    expect(formatCellValue(1234.6, 'Int')).toBe('1,235');
    expect(formatCellValue(1.23456, 'Float')).toBe('1.2346');
    expect(formatCellValue(0.5, 'Percent')).toContain('%');
    expect(formatCellValue(12, 'Currency')).toContain('12');
    expect(formatCellValue(0.8, 'Rating')).toBe('4.0 / 5');
  });

  it('formats date field types through the locale formatters', () => {
    const date = new Date(2026, 0, 5, 14, 30);
    expect(formatCellValue(date, 'Date')).toBe('Jan 5');
    expect(formatCellValue(date, 'Datetime')).toContain('Jan 5');
    expect(formatCellValue(date, 'Time')).toMatch(/2:30/u);
  });

  it('falls back to the string form for unknown field types', () => {
    expect(formatCellValue('plain', 'Data')).toBe('plain');
    expect(formatCellValue(42, 'Data')).toBe('42');
  });
});

describe(compareValues, () => {
  it('sorts empty values last', () => {
    expect(compareValues(null, null, 'Data')).toBe(0);
    expect(compareValues(undefined, 'a', 'Data')).toBe(1);
    expect(compareValues('a', null, 'Data')).toBe(-1);
  });

  it('compares numeric field types numerically, treating NaN as zero', () => {
    expect(compareValues(2, 10, 'Int')).toBeLessThan(0);
    expect(compareValues('x', 1, 'Float')).toBeLessThan(0);
  });

  it('compares dates as strings and text naturally', () => {
    expect(compareValues('2026-01-01', '2026-02-01', 'Date')).toBeLessThan(0);
    expect(compareValues('item 2', 'item 10', 'Data')).toBeLessThan(0);
    expect(compareValues('Apple', 'apple', 'Data')).toBe(0);
  });
});

describe(aggregateRows, () => {
  it('counts rows', () => {
    expect(aggregateRows(rows, groupBy('count'))).toBe(4);
  });

  it('falls back without an aggregation field: sum counts rows, others are zero', () => {
    expect(aggregateRows(rows, groupBy('sum'))).toBe(4);
    expect(aggregateRows(rows, groupBy('avg'))).toBe(0);
  });

  it('aggregates the field values', () => {
    expect(aggregateRows(rows, groupBy('sum', 'amount'))).toBe(65);
    expect(aggregateRows(rows, groupBy('avg', 'amount'))).toBe(16.25);
    expect(aggregateRows(rows, groupBy('min', 'amount'))).toBe(5);
    expect(aggregateRows(rows, groupBy('max', 'amount'))).toBe(30);
  });

  it('returns zero for an empty group', () => {
    expect(aggregateRows([], groupBy('max', 'amount'))).toBe(0);
  });
});

describe('groupRows and sortRows', () => {
  it('buckets rows by field value, labelling missing values', () => {
    const grouped = groupRows(rows, groupBy('sum', 'amount'), '(empty)');
    expect(Object.keys(grouped)).toStrictEqual(['x', 'y', '(empty)']);
    expect(grouped.x.rows).toHaveLength(2);
    expect(grouped.x.aggregationValue).toBe(30);
    expect(grouped['(empty)'].aggregationValue).toBe(5);
  });

  it('sorts by a column in either direction and leaves rows alone when unsorted', () => {
    const asc = sortRows(rows, columns, { field: 'amount', dir: 'asc' }).map((row) => row.name);
    const desc = sortRows(rows, columns, { field: 'amount', dir: 'desc' }).map((row) => row.name);
    expect(asc).toStrictEqual(['d', 'a', 'c', 'b']);
    expect(desc).toStrictEqual(['b', 'c', 'a', 'd']);
    expect(sortRows(rows, columns, null)).toBe(rows);
  });
});

describe('state transitions', () => {
  it('cycles a column sort asc, desc, off and restarts on a new column', () => {
    const asc = nextSort(null, 'a');
    expect(asc).toStrictEqual({ field: 'a', dir: 'asc' });
    const desc = nextSort(asc, 'a');
    expect(desc).toStrictEqual({ field: 'a', dir: 'desc' });
    expect(nextSort(desc, 'a')).toBeNull();
    expect(nextSort(desc, 'b')).toStrictEqual({ field: 'b', dir: 'asc' });
  });

  it('toggles set membership without mutating the input', () => {
    const base = new Set(['a']);
    expect([...toggledSet(base, 'b')]).toStrictEqual(['a', 'b']);
    expect([...toggledSet(base, 'a')]).toStrictEqual([]);
    expect([...base]).toStrictEqual(['a']);
  });

  it('derives group-by from a picked field and aggregation', () => {
    expect(groupByForField(null, null)).toBeNull();
    expect(groupByForField(null, '')).toBeNull();
    expect(groupByForField(null, 'team')).toMatchObject({ field: 'team', aggregation: 'count' });
    expect(groupByForField(null, 'team')?.aggregationField).toBeUndefined();
    expect(groupByForField(groupBy('sum', 'amount'), 'name')).toStrictEqual({
      field: 'name',
      aggregation: 'sum',
      aggregationField: 'amount',
    });
    const numeric = [columns[2]];
    expect(groupByForAggregation(groupBy('count'), 'sum', numeric).aggregationField).toBe('amount');
    expect(groupByForAggregation(groupBy('sum', 'other'), 'avg', numeric).aggregationField).toBe('other');
    expect(groupByForAggregation(groupBy('sum', 'amount'), 'count', numeric).aggregationField).toBeUndefined();
  });
});

describe('keyboard focus helpers', () => {
  const grouped = groupRows(rows, groupBy('count'), '(empty)');
  const entries = Object.entries(grouped);

  it('lists group headers then the rows of expanded groups', () => {
    const items = buildFocusItems(groupBy('count'), entries, new Set(['y']), rows);
    expect(items.map((item) => (item.type === 'group' ? `g:${item.key}` : `r:${item.index}`))).toStrictEqual([
      'g:x',
      'r:0',
      'r:1',
      'g:y',
      'g:(empty)',
      'r:0',
    ]);
  });

  it('lists plain rows when ungrouped', () => {
    expect(buildFocusItems(null, null, new Set(), rows)).toHaveLength(4);
  });

  it('finds the focused item and the group an arrow key acts on', () => {
    const items = buildFocusItems(groupBy('count'), entries, new Set(['y']), rows);
    expect(focusItemAt(items, -1)).toBeUndefined();
    expect(focusItemAt(items, 1)?.type).toBe('row');
    const expanded = focusItemAt(items, 0);
    const collapsed = focusItemAt(items, 3);
    const collapsedSet = new Set(['y']);
    expect(groupKeyToToggle(expanded, collapsedSet, false)).toBe('x');
    expect(groupKeyToToggle(expanded, collapsedSet, true)).toBeUndefined();
    expect(groupKeyToToggle(collapsed, collapsedSet, true)).toBe('y');
    expect(groupKeyToToggle(focusItemAt(items, 1), collapsedSet, false)).toBeUndefined();
    expect(groupKeyToToggle(undefined, collapsedSet, false)).toBeUndefined();
  });
});

describe('presentation helpers', () => {
  it('labels a group aggregation', () => {
    expect(groupAggregationLabel(groupBy('count'), columns, 'Count', 3)).toBe('Count: 3');
    expect(groupAggregationLabel(groupBy('sum', 'amount'), columns, 'Sum', 60)).toBe('Sum(Amount): 60');
    expect(groupAggregationLabel(groupBy('sum', 'missing'), columns, 'Sum', 1)).toBe('Sum(missing): 1');
    expect(groupAggregationLabel(groupBy('sum'), columns, 'Sum', 1)).toBe('Sum(): 1');
  });

  it('exports only the enabled columns', () => {
    expect(exportRows(rows.slice(0, 1), [columns[0], columns[2]])).toStrictEqual([{ name: 'a', amount: 10 }]);
  });
});

describe(aggregationFieldLabel, () => {
  const none = new Map<string, string>().get('aggregationField');

  it('names the aggregated column by its label', () => {
    expect(aggregationFieldLabel(columns, 'amount')).toBe('Amount');
  });

  it('falls back to the raw field name when no column carries it', () => {
    expect(aggregationFieldLabel(columns, 'ghost')).toBe('ghost');
    expect(aggregationFieldLabel(columns, '')).toBe('');
  });

  it('is nothing while no field is chosen', () => {
    expect(aggregationFieldLabel(columns, none)).toBeUndefined();
  });
});
