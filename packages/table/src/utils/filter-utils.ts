import { parseCalendarDate } from '@repo/theme';
import type { DateInput } from '@repo/theme';

import { t } from '../shared/t';
import type { DataTableColumnType, FilterOperator, FilterValue, TableFilter } from '../types';

import { isMoneyString, moneyComparator } from './money';

/**
 * Order a date cell against a date comparand.
 *
 * Both sides go through the day-grid parse, because they routinely arrive in
 * different forms: rows carry date-only "YYYY-MM-DD" strings while the filter
 * UI hands back `Date` objects built from local parts. `new Date("YYYY-MM-DD")`
 * is UTC midnight, so parsing them apart put a row on the previous local day
 * west of UTC and ordered it before a comparand naming the very same day.
 * Unparseable input on either side matches nothing, as NaN comparison did.
 */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- arbitrary cell value and comparand; parseCalendarDate is the parse boundary
const compareDates = (value: unknown, filterValue: unknown, ordered: (a: number, b: number) => boolean): boolean => {
  // SAFETY: parseCalendarDate returns null for any unparseable input (non-strings go through `new Date(value)`)
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
  const left = parseCalendarDate(value as DateInput);
  // SAFETY: as above, the comparand is parsed the same way
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
  const right = parseCalendarDate(filterValue as DateInput);
  return left && right ? ordered(left.getTime(), right.getTime()) : false;
};

// Filter ID Generation

// oxlint-disable-next-line sonarjs/pseudo-random -- uniqueness for a UI-local id, not a security token
export const generateFilterId = (): string => `filter-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;

// Filter Serialization/Deserialization

export const serializeFilters = (filters: TableFilter[]): string => {
  try {
    return JSON.stringify(filters);
  } catch (error) {
    console.warn('Failed to serialize filters:', error);
    return '[]';
  }
};

export const deserializeFilters = (filterString: string): TableFilter[] => {
  try {
    const parsed: unknown = JSON.parse(filterString);
    // SAFETY: the string is produced by serializeFilters from TableFilter[]; element shape is not re-validated here
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Array.isArray narrows to any[]; see SAFETY above
    return Array.isArray(parsed) ? (parsed as TableFilter[]) : [];
  } catch (error) {
    console.warn('Failed to deserialize filters:', error);
    return [];
  }
};

// Filter Application Logic

/**
 * Order a money cell against a money comparand (MPO-252).
 *
 * Money is a decimal STRING, so `Number()` would round it and `<` would
 * compare it lexically — "9.00" above "10.00". Both sides go through the
 * exact BigInt comparator. A comparand that is not a decimal string matches
 * nothing, the way a NaN numeric comparison already did.
 */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- arbitrary cell value and comparand; isMoneyString is the parse boundary
const compareMoneyValues = (value: unknown, filterValue: unknown, ordered: (delta: number) => boolean): boolean => {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- a numeric comparand is accepted as its decimal string
  const right = typeof filterValue === 'number' ? String(filterValue) : filterValue;
  if (!isMoneyString(value) || !isMoneyString(right)) {
    return false;
  }
  return ordered(moneyComparator(value, right));
};

/** Loose, case-insensitive text form used by the text operators. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- arbitrary cell/filter values; loose String() matching is the operator contract
const lowerText = (input: unknown): string => String(input).toLowerCase();

/** Everything one operator evaluator needs about the cell and the filter. */
interface FilterContext {
  value: unknown;
  filterVal: unknown;
  values?: readonly unknown[];
  columnType: Exclude<DataTableColumnType, 'select'>;
  /** Lower-cased text form of the cell value. */
  text: string;
  /** Lower-cased text form of the filter operand. */
  filterText: string;
}

type FilterEvaluator = (ctx: FilterContext) => boolean;

/** Sign of `a - b`, NaN when unordered (so every sign test then fails, as a NaN comparison did). */
const compareNumbers = (a: number, b: number): number => {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return a === b ? 0 : Number.NaN;
};

const compareText = (a: string, b: string): number => {
  if (a < b) {
    return -1;
  }
  return a > b ? 1 : 0;
};

const isZero = (delta: number) => delta === 0;

/** Operator as a test on the ordering delta of cell vs operand. */
const ORDER_TESTS = {
  isLessThan: (delta: number) => delta < 0,
  isGreaterThan: (delta: number) => delta > 0,
  isLessThanOrEqual: (delta: number) => delta <= 0,
  isGreaterThanOrEqual: (delta: number) => delta >= 0,
};

const textOperator =
  (test: (text: string, filterText: string) => boolean): FilterEvaluator =>
  ({ text, filterText }) =>
    test(text, filterText);

/** Number/money columns order numerically/exactly; everything else orders as text. */
const orderedOperator =
  (test: (delta: number) => boolean): FilterEvaluator =>
  ({ columnType, value, filterVal, text, filterText }) => {
    if (columnType === 'money') {
      return compareMoneyValues(value, filterVal, test);
    }
    return test(
      columnType === 'number' ? compareNumbers(Number(value), Number(filterVal)) : compareText(text, filterText),
    );
  };

// Date filters — see `compareDates`: both sides take the day-grid parse so
// a date-only row never compares as UTC midnight against a local comparand.
const dateOrderedOperator =
  (test: (delta: number) => boolean): FilterEvaluator =>
  ({ columnType, value, filterVal, text, filterText }) =>
    columnType === 'date' ? compareDates(value, filterVal, (a, b) => test(a - b)) : test(compareText(text, filterText));

const isEqual: FilterEvaluator = ({ columnType, value, filterVal, text, filterText }) => {
  if (columnType === 'money') {
    return compareMoneyValues(value, filterVal, isZero);
  }
  if (columnType === 'number') {
    return Number(value) === Number(filterVal);
  }
  if (columnType === 'boolean') {
    return Boolean(value) === Boolean(filterVal);
  }
  return text === filterText;
};

/** The first two operands of a range filter, or undefined when fewer than two were given. */
const rangeBounds = (values?: readonly unknown[]) => (values && values.length >= 2 ? values : undefined);

const isBetween: FilterEvaluator = ({ columnType, value, values }) => {
  const bounds = rangeBounds(values);
  if (!bounds) {
    return false;
  }
  if (columnType === 'money') {
    return (
      compareMoneyValues(value, bounds[0], (delta) => delta >= 0) &&
      compareMoneyValues(value, bounds[1], (delta) => delta <= 0)
    );
  }
  const numValue = Number(value);
  return numValue >= Number(bounds[0]) && numValue <= Number(bounds[1]);
};

const isNotBetween: FilterEvaluator = ({ columnType, value, values }) => {
  const bounds = rangeBounds(values);
  if (!bounds) {
    return true;
  }
  if (columnType === 'money') {
    return (
      compareMoneyValues(value, bounds[0], (delta) => delta < 0) ||
      compareMoneyValues(value, bounds[1], (delta) => delta > 0)
    );
  }
  const numValue = Number(value);
  return numValue < Number(bounds[0]) || numValue > Number(bounds[1]);
};

const isAnyOf: FilterEvaluator = ({ values, filterVal, text }) =>
  values ? values.some((v) => lowerText(v) === text) : lowerText(filterVal) === text;

const FILTER_EVALUATORS: Record<FilterOperator, FilterEvaluator> = {
  // Text Filters
  contains: textOperator((text, filterText) => text.includes(filterText)),
  doesNotContain: textOperator((text, filterText) => !text.includes(filterText)),
  startsWith: textOperator((text, filterText) => text.startsWith(filterText)),
  endsWith: textOperator((text, filterText) => text.endsWith(filterText)),
  isEmpty: ({ value }) => value === '',
  isNotEmpty: ({ value }) => value !== '',

  // Equality operators - handle different types
  is: isEqual,
  isNot: (ctx) => (ctx.columnType === 'boolean' ? ctx.text !== ctx.filterText : !isEqual(ctx)),

  // Number Filters
  isLessThan: orderedOperator(ORDER_TESTS.isLessThan),
  isGreaterThan: orderedOperator(ORDER_TESTS.isGreaterThan),
  isLessThanOrEqual: orderedOperator(ORDER_TESTS.isLessThanOrEqual),
  isGreaterThanOrEqual: orderedOperator(ORDER_TESTS.isGreaterThanOrEqual),
  isBetween,
  isNotBetween,

  // Date Filters
  isBefore: dateOrderedOperator(ORDER_TESTS.isLessThan),
  isAfter: dateOrderedOperator(ORDER_TESTS.isGreaterThan),
  isOnOrBefore: dateOrderedOperator(ORDER_TESTS.isLessThanOrEqual),
  isOnOrAfter: dateOrderedOperator(ORDER_TESTS.isGreaterThanOrEqual),

  // Option Filters
  isAnyOf,
  isNoneOf: (ctx) => !isAnyOf(ctx),
};

export const applyFilterToValue = (
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- arbitrary row cell value; each operator coerces it the way it needs
  value: unknown,
  filterValue: FilterValue,
  columnType: Exclude<DataTableColumnType, 'select'> = 'text',
): boolean => {
  const { operator } = filterValue;

  // A null/undefined cell only ever satisfies isEmpty.
  if (value == null) {
    return operator === 'isEmpty';
  }

  // An unknown runtime operator admits every row.
  const evaluate: FilterEvaluator | undefined = FILTER_EVALUATORS[operator];
  if (evaluate === undefined) {
    return true;
  }
  return evaluate({
    value,
    filterVal: filterValue.value,
    values: filterValue.values,
    columnType,
    text: lowerText(value),
    filterText: lowerText(filterValue.value),
  });
};

// Filter Validation

interface FilterValidation {
  isValid: boolean;
  errors: string[];
}

export const validateFilter = (filter: Partial<TableFilter>): FilterValidation => {
  const errors: string[] = [];

  if (filter.columnId === undefined || filter.columnId === '') {
    errors.push('Column ID is required');
  }

  if (!filter.value?.operator) {
    errors.push('Filter operator is required');
  }

  // Validate operator-specific requirements
  const operator = filter.value?.operator;
  const values = filter.value?.values;
  const hasSingleValue = Boolean(filter.value?.value);

  if (operator === 'isBetween' || operator === 'isNotBetween') {
    if (!values || values.length < 2) {
      errors.push('Between operators require at least 2 values');
    }
  } else if ((operator === 'isAnyOf' || operator === 'isNoneOf') && !values && !hasSingleValue) {
    errors.push('Option operators require values array or single value');
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
};

// Column Type Inference

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- inference over an arbitrary cell value is the point of this helper
export const inferColumnType = (value: unknown): Exclude<DataTableColumnType, 'select' | 'money'> => {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- type inference from the runtime representation is the point of this helper
  if (typeof value === 'boolean') {
    return 'boolean';
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- see above
  if (typeof value === 'number') {
    return 'number';
  }
  if (value instanceof Date || (!Number.isNaN(Date.parse(String(value))) && !Number.isNaN(Number(value)))) {
    return 'date';
  }
  return 'text';
};

// Filter Combination Logic (AND/OR operations)

export const combineFilters =
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- returned predicate runs over arbitrary cell values
  (filters: TableFilter[], combinationMode: 'AND' | 'OR' = 'AND'): ((value: unknown, columnId: string) => boolean) =>
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- predicate over arbitrary cell values
    (value: unknown, columnId: string) => {
      if (filters.length === 0) {
        return true;
      }

      const columnFilters = filters.filter((f) => f.columnId === columnId);

      if (columnFilters.length === 0) {
        return true;
      }

      if (combinationMode === 'AND') {
        return columnFilters.every((filter) => {
          // Get column type (you'd need to pass this or infer it)
          const columnType = inferColumnType(value);
          return applyFilterToValue(value, filter.value, columnType);
        });
      }
      return columnFilters.some((filter) => {
        const columnType = inferColumnType(value);
        return applyFilterToValue(value, filter.value, columnType);
      });
    };

// Filter Description Generation

// A type alias (not an interface) so it is assignable to t()'s Record<string, unknown> options.
// oxlint-disable-next-line typescript/consistent-type-definitions -- interfaces lack the implicit index signature t() options need
type DescribeOptions = { column: string; value: unknown };

type FilterDescriber = (opts: DescribeOptions, values?: readonly unknown[]) => string;

const describeRange =
  (between: FilterDescriber, fallback: FilterDescriber): FilterDescriber =>
  (opts, values) =>
    values ? between(opts, values) : fallback(opts);

const FILTER_DESCRIBERS: Record<FilterOperator, FilterDescriber> = {
  contains: (opts) => t('{{column}} contains "{{value}}"', opts),
  doesNotContain: (opts) => t('{{column}} does not contain "{{value}}"', opts),
  is: (opts) => t('{{column}} is "{{value}}"', opts),
  isNot: (opts) => t('{{column}} is not "{{value}}"', opts),
  startsWith: (opts) => t('{{column}} starts with "{{value}}"', opts),
  endsWith: (opts) => t('{{column}} ends with "{{value}}"', opts),
  isEmpty: (opts) => t('{{column}} is empty', opts),
  isNotEmpty: (opts) => t('{{column}} is not empty', opts),
  isLessThan: (opts) => t('{{column}} < {{value}}', opts),
  isGreaterThan: (opts) => t('{{column}} > {{value}}', opts),
  isLessThanOrEqual: (opts) => t('{{column}} ≤ {{value}}', opts),
  isGreaterThanOrEqual: (opts) => t('{{column}} ≥ {{value}}', opts),
  isBetween: describeRange(
    (opts, values) =>
      t('{{column}} between {{min}} and {{max}}', { column: opts.column, min: values?.[0], max: values?.[1] }),
    (opts) => t('{{column}} is between', opts),
  ),
  isNotBetween: describeRange(
    (opts, values) =>
      t('{{column}} not between {{min}} and {{max}}', { column: opts.column, min: values?.[0], max: values?.[1] }),
    (opts) => t('{{column}} is not between', opts),
  ),
  isBefore: (opts) => t('{{column}} is before {{value}}', opts),
  isAfter: (opts) => t('{{column}} is after {{value}}', opts),
  isOnOrBefore: (opts) => t('{{column}} is on or before {{value}}', opts),
  isOnOrAfter: (opts) => t('{{column}} is on or after {{value}}', opts),
  isAnyOf: describeRange(
    (opts, values) => t('{{column}} is any of: {{list}}', { column: opts.column, list: values?.join(', ') }),
    (opts) => t('{{column}} is "{{value}}"', opts),
  ),
  isNoneOf: describeRange(
    (opts, values) => t('{{column}} is none of: {{list}}', { column: opts.column, list: values?.join(', ') }),
    (opts) => t('{{column}} is not "{{value}}"', opts),
  ),
};

export const getFilterDescription = (filter: TableFilter): string => {
  const described: { operator: FilterOperator; value: unknown; values?: readonly unknown[] } = filter.value;
  const { operator, value, values } = described;
  const columnLabel = filter.label ?? filter.columnId;
  // An unknown runtime operator keeps the old raw text.
  const describe: FilterDescriber | undefined = FILTER_DESCRIBERS[operator];
  if (describe === undefined) {
    return `${columnLabel} ${operator} ${String(value)}`;
  }
  return describe({ column: columnLabel, value }, values);
};

// Filter Preset Management

export interface FilterPreset {
  id: string;
  name: string;
  description?: string;
  filters: TableFilter[];
  createdAt: Date;
  updatedAt: Date;
}

/** A FilterPreset after a JSON round-trip: the Dates arrive as strings. */
type SerializedFilterPreset = Omit<FilterPreset, 'createdAt' | 'updatedAt'> & { createdAt: string; updatedAt: string };

export const createFilterPreset = (name: string, filters: TableFilter[], description?: string): FilterPreset => {
  const now = new Date();
  return {
    id: `preset-${Date.now()}`,
    name,
    description,
    // Deep copy. JSON round-trip on purpose: presets are persisted as JSON, and structuredClone is not on every Hermes runtime.
    // oxlint-disable-next-line unicorn/prefer-structured-clone, react-doctor/no-json-parse-stringify-clone, typescript/no-unsafe-assignment -- see above
    filters: JSON.parse(JSON.stringify(filters)),
    createdAt: now,
    updatedAt: now,
  };
};

export const serializeFilterPresets = (presets: FilterPreset[]): string => {
  try {
    return JSON.stringify(presets);
  } catch (error) {
    console.warn('Failed to serialize filter presets:', error);
    return '[]';
  }
};

export const deserializeFilterPresets = (presetString: string): FilterPreset[] => {
  try {
    const parsed: unknown = JSON.parse(presetString);
    if (!Array.isArray(parsed)) {
      return [];
    }
    // SAFETY: the string is produced by serializeFilterPresets; only the Date fields need reviving
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Array.isArray narrows to any[]; see SAFETY above
    const presets = parsed as SerializedFilterPreset[];
    return presets.map((preset) => ({
      ...preset,
      createdAt: new Date(preset.createdAt),
      updatedAt: new Date(preset.updatedAt),
    }));
  } catch (error) {
    console.warn('Failed to deserialize filter presets:', error);
    return [];
  }
};
