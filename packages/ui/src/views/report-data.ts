import {
  formatAbsoluteDate,
  formatAbsoluteDateTime,
  formatCurrency,
  formatNumber,
  formatPercent,
  formatTimeOfDay,
} from '@repo/theme';

import { isNonEmpty, isNumber, isString } from './guards';

export const AGGREGATIONS = ['count', 'sum', 'avg', 'min', 'max'] as const;

export interface ReportColumn {
  fieldname: string;
  label: string;
  fieldtype: string;
  enabled: boolean;
}

export interface GroupByConfig {
  field: string;
  aggregation: (typeof AGGREGATIONS)[number];
  aggregationField?: string;
}

/** One report record: rows are keyed by the report's own field names. */
export interface ReportRow {
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- exported API: report rows have no owner shape, the columns prop names the fields at runtime
  [field: string]: unknown;
}

const numericFieldTypes = new Set(['Int', 'Float', 'Currency', 'Percent', 'Rating', 'Duration']);

export type SortDir = 'asc' | 'desc';
export type SortState = { field: string; dir: SortDir } | null;
export type FocusItem = { type: 'group'; key: string } | { type: 'row'; row: ReportRow; index: number };
export type CellValue = string | number | boolean | Date | null | undefined;
export interface ReportGroup {
  rows: ReportRow[];
  aggregationValue: number;
}

export const isNumericFieldType = (fieldtype: string): boolean => numericFieldTypes.has(fieldtype);

const isBoolean = (value: unknown): value is boolean => value === true || value === false;

const isScalar = (value: unknown): value is string | number | boolean =>
  isString(value) || isNumber(value) || isBoolean(value);

const isCellValue = (value: unknown): value is CellValue => value == null || isScalar(value) || value instanceof Date;

/** A row field as a displayable value; anything that is not a primitive or Date reads as empty. */
export const cellOf = (row: ReportRow, field: string): CellValue => {
  const raw = row[field];
  return isCellValue(raw) ? raw : undefined;
};

type CellFormatter = (value: string | number | Date, numeric: string | number | undefined) => string;

/** Formatters by field type; `numeric` is the value without a Date reading (numeric formatters take string | number). */
const CELL_FORMATTERS = new Map<string, CellFormatter>([
  [
    'Check',
    (value) => {
      const checked = Boolean(value);
      return checked ? 'Yes' : 'No';
    },
  ],
  ['Currency', (_value, numeric) => formatCurrency(numeric)],
  ['Float', (_value, numeric) => formatNumber(numeric, { maximumFractionDigits: 4 })],
  ['Int', (_value, numeric) => formatNumber(numeric, { maximumFractionDigits: 0 })],
  ['Percent', (_value, numeric) => formatPercent(numeric, { precision: 1 })],
  ['Rating', (value) => `${formatNumber(Number(value) * 5, { precision: 1 })} / 5`],
  ['Date', (value) => formatAbsoluteDate(value)],
  ['Datetime', (value) => formatAbsoluteDateTime(value)],
  ['Time', (value) => formatTimeOfDay(value)],
]);

export const formatCellValue = (value: CellValue, fieldtype: string): string => {
  if (value === null || value === undefined) {
    return '—';
  }
  if (value === true || value === false) {
    return value ? 'Yes' : 'No';
  }
  const format = CELL_FORMATTERS.get(fieldtype);
  if (format === undefined) {
    return String(value);
  }
  const numeric = value instanceof Date ? undefined : value;
  return format(value, numeric);
};

/** Empty values sort last: undefined when both are present and the values themselves must be compared. */
const compareEmpty = (a: CellValue, b: CellValue): number | undefined => {
  if (a == null) {
    return b == null ? 0 : 1;
  }
  return b == null ? -1 : undefined;
};

const isTemporalFieldType = (fieldtype: string): boolean =>
  fieldtype === 'Date' || fieldtype === 'Datetime' || fieldtype === 'Time';

export const compareValues = (a: CellValue, b: CellValue, fieldtype: string): number => {
  const empty = compareEmpty(a, b);
  if (empty !== undefined) {
    return empty;
  }
  if (isNumericFieldType(fieldtype)) {
    return (Number(a) || 0) - (Number(b) || 0);
  }
  if (isTemporalFieldType(fieldtype)) {
    return String(a).localeCompare(String(b));
  }
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
};

export const numberAt = (row: ReportRow, field: string): number => Number(row[field]) || 0;

const sumOf = (values: number[]): number => values.reduce((acc, value) => acc + value, 0);

const AGGREGATORS: Record<Exclude<GroupByConfig['aggregation'], 'count'>, (values: number[]) => number> = {
  sum: sumOf,
  avg: (values) => sumOf(values) / values.length,
  min: (values) => Math.min(...values),
  max: (values) => Math.max(...values),
};

/** Aggregates one group. With no aggregation field, `sum` falls back to the row count and the others to 0. */
export const aggregateRows = (rows: ReportRow[], { aggregation, aggregationField: field }: GroupByConfig): number => {
  if (aggregation === 'count') {
    return rows.length;
  }
  if (!isNonEmpty(field)) {
    return aggregation === 'sum' ? rows.length : 0;
  }
  if (rows.length === 0) {
    return 0;
  }
  return AGGREGATORS[aggregation](rows.map((row) => numberAt(row, field)));
};

export const groupRows = (
  rows: ReportRow[],
  groupBy: GroupByConfig,
  emptyLabel: string,
): Record<string, ReportGroup> => {
  const rowsByKey = new Map<string, ReportRow[]>();
  for (const row of rows) {
    const key = String(cellOf(row, groupBy.field) ?? emptyLabel);
    const bucket = rowsByKey.get(key);
    if (bucket === undefined) {
      rowsByKey.set(key, [row]);
    } else {
      bucket.push(row);
    }
  }
  return Object.fromEntries(
    [...rowsByKey].map(([key, keyRows]) => [key, { rows: keyRows, aggregationValue: aggregateRows(keyRows, groupBy) }]),
  );
};

export const sortRows = (rows: ReportRow[], columns: ReportColumn[], sort: SortState): ReportRow[] => {
  if (!sort) {
    return rows;
  }
  const col = columns.find((c) => c.fieldname === sort.field);
  const fieldtype = col?.fieldtype ?? 'Data';
  return rows.toSorted((a, b) => {
    const cmp = compareValues(cellOf(a, sort.field), cellOf(b, sort.field), fieldtype);
    return sort.dir === 'asc' ? cmp : -cmp;
  });
};

/** Header click: ascending, then descending, then unsorted; a different column restarts at ascending. */
export const nextSort = (prev: SortState, field: string): SortState => {
  if (prev?.field !== field) {
    return { field, dir: 'asc' };
  }
  return prev.dir === 'asc' ? { field, dir: 'desc' } : null;
};

export const toggledSet = (prev: Set<string>, key: string): Set<string> => {
  const next = new Set(prev);
  if (!next.delete(key)) {
    next.add(key);
  }
  return next;
};

export const buildFocusItems = (
  groupBy: GroupByConfig | null | undefined,
  groupEntries: [string, ReportGroup][] | null,
  collapsedGroups: Set<string>,
  sortedData: ReportRow[],
): FocusItem[] => {
  if (groupBy && groupEntries) {
    const items: FocusItem[] = [];
    for (const [key, group] of groupEntries) {
      items.push({ type: 'group', key });
      if (!collapsedGroups.has(key)) {
        for (const [index, row] of group.rows.entries()) {
          items.push({ type: 'row', row, index });
        }
      }
    }
    return items;
  }
  return sortedData.map((row, index) => ({ type: 'row' as const, row, index }));
};

/** The item under keyboard focus, or undefined when nothing is focused. */
export const focusItemAt = (focusItems: FocusItem[], index: number): FocusItem | undefined =>
  index < 0 ? undefined : focusItems[index];

/** The group a collapse/expand arrow acts on: only a focused group header in the given collapsed state. */
export const groupKeyToToggle = (
  item: FocusItem | undefined,
  collapsedGroups: Set<string>,
  collapsed: boolean,
): string | undefined => (item?.type === 'group' && collapsedGroups.has(item.key) === collapsed ? item.key : undefined);

/** Group-by after picking a field: none clears grouping, otherwise the new field keeps the aggregation. */
export const groupByForField = (
  current: GroupByConfig | null | undefined,
  fieldname: string | null,
): GroupByConfig | null => {
  if (fieldname === null || fieldname === '') {
    return null;
  }
  return {
    field: fieldname,
    aggregation: current?.aggregation ?? 'count',
    aggregationField: current?.aggregationField,
  };
};

/** Group-by after picking an aggregation; `count` needs no field, the others default to the first numeric one. */
export const groupByForAggregation = (
  current: GroupByConfig,
  aggregation: GroupByConfig['aggregation'],
  numericColumns: ReportColumn[],
): GroupByConfig => ({
  ...current,
  aggregation,
  aggregationField: aggregation === 'count' ? undefined : (current.aggregationField ?? numericColumns[0]?.fieldname),
});

/** The header line of a group: `Count: 3` or `Sum(Amount): 120`. */
export const groupAggregationLabel = (
  groupBy: GroupByConfig,
  columns: ReportColumn[],
  aggregationLabel: string,
  aggregationValue: number,
): string => {
  if (groupBy.aggregation === 'count') {
    return `${aggregationLabel}: ${formatNumber(aggregationValue, { maximumFractionDigits: 0 })}`;
  }
  const aggFieldCol = isNonEmpty(groupBy.aggregationField)
    ? columns.find((c) => c.fieldname === groupBy.aggregationField)
    : null;
  return `${aggregationLabel}(${aggFieldCol?.label ?? groupBy.aggregationField ?? ''}): ${formatNumber(aggregationValue)}`;
};

/** Export rows: the enabled columns only, in column order. */
export const exportRows = (rows: ReportRow[], enabledColumns: ReportColumn[]): ReportRow[] =>
  rows.map((row) => {
    const filtered: ReportRow = {};
    for (const col of enabledColumns) {
      filtered[col.fieldname] = row[col.fieldname];
    }
    return filtered;
  });

/** The aggregated field as the menu names it: the column's label, else the raw field name, else nothing chosen. */
export const aggregationFieldLabel = (
  columns: ReportColumn[],
  aggregationField: string | undefined,
): string | undefined => {
  const column = isNonEmpty(aggregationField) ? columns.find((c) => c.fieldname === aggregationField) : undefined;
  return column?.label ?? aggregationField;
};
