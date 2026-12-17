import { useMemo, useState } from 'react';

import { groupRows, readField } from '../utils/group-data';
import type { AggregationResult, GroupedData } from '../utils/group-data';

// ---- Types (duplicated from DataTableGrouping to avoid importing JSX component) ----

export type AggregationFunction = 'count' | 'sum' | 'avg' | 'min' | 'max' | 'custom';

export interface AggregationConfig {
  column: string;
  function: AggregationFunction;
  label?: string;
  // oxlint-disable-next-line anti-slop/no-unknown-returns -- the custom aggregate is caller-defined and stored opaquely
  customFunction?: (values: unknown[]) => unknown;
}

// ---- Grouping Utility (duplicated from DataTableGrouping) ----

const sumOf = (values: unknown[]): number => {
  let total = 0;
  for (const val of values) {
    const num = Number(val);
    total += Number.isNaN(num) ? 0 : num;
  }
  return total;
};

interface AggregateInput {
  agg: AggregationConfig;
  items: unknown[];
  /** The column's non-null values. */
  values: unknown[];
}

const averageOf = (values: unknown[]) =>
  values.length > 0 ? Math.round((sumOf(values) / values.length) * 100) / 100 : 0;

const extremeOf = (values: unknown[], pick: (...nums: number[]) => number) =>
  values.length > 0 ? pick(...values.map(Number)) : 0;

// Each function's result lands under the key of the same name on AggregationResult.
// oxlint-disable-next-line anti-slop/no-unknown-returns -- the custom aggregate is caller-defined and stored opaquely
const AGGREGATE_VALUES: Record<AggregationFunction, (input: AggregateInput) => unknown> = {
  count: ({ items }) => items.length,
  sum: ({ values }) => sumOf(values),
  avg: ({ values }) => averageOf(values),
  min: ({ values }) => extremeOf(values, Math.min),
  max: ({ values }) => extremeOf(values, Math.max),
  custom: ({ agg, values }) => (agg.customFunction ? agg.customFunction(values) : null),
};

const aggregate = (agg: AggregationConfig, items: unknown[], result: AggregationResult): void => {
  const values = items.map((item) => readField(item, agg.column)).filter((val) => val != null);
  // An unknown runtime function leaves the column's result empty.
  // oxlint-disable-next-line anti-slop/no-unknown-returns -- the custom aggregate is caller-defined and stored opaquely
  const compute: ((input: AggregateInput) => unknown) | undefined = AGGREGATE_VALUES[agg.function];
  if (compute !== undefined) {
    Object.assign(result, { [agg.function]: compute({ agg, items, values }) });
  }
};

const groupDataInternal = <T>(
  data: T[],
  groupByColumns: string[],
  aggregations: AggregationConfig[],
  maxDepth = 5,
): GroupedData<T>[] | null =>
  groupRows(data, groupByColumns, maxDepth, (items) => {
    const aggregationsResult: Record<string, AggregationResult> = {};

    for (const agg of aggregations) {
      aggregationsResult[agg.column] ??= {};
      aggregate(agg, items, aggregationsResult[agg.column]);
    }

    return aggregationsResult;
  });

// ---- Hook ----

export interface UseTableGroupingOptions<T = unknown> {
  data?: T[];
  initialGrouping?: string[];
  initialAggregations?: AggregationConfig[];
  maxDepth?: number;
}

export interface UseTableGroupingReturn<T = unknown> {
  grouping: string[];
  setGrouping: React.Dispatch<React.SetStateAction<string[]>>;
  aggregations: AggregationConfig[];
  setAggregations: React.Dispatch<React.SetStateAction<AggregationConfig[]>>;
  groupedData: GroupedData<T>[] | null;
  isGrouped: boolean;
}

export const useTableGrouping = <T = unknown>({
  data = [],
  initialGrouping = [],
  initialAggregations = [],
  maxDepth = 5,
}: UseTableGroupingOptions<T> = {}): UseTableGroupingReturn<T> => {
  const [grouping, setGrouping] = useState<string[]>(initialGrouping);
  const [aggregations, setAggregations] = useState<AggregationConfig[]>(initialAggregations);

  const groupedData = useMemo(() => {
    if (grouping.length === 0) {
      return null;
    }
    return groupDataInternal(data, grouping, aggregations, maxDepth);
  }, [data, grouping, aggregations, maxDepth]);

  const isGrouped = grouping.length > 0;

  return {
    grouping,
    setGrouping,
    aggregations,
    setAggregations,
    groupedData,
    isGrouped,
  };
};
