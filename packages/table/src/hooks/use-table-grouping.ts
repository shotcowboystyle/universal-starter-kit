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

const aggregate = (agg: AggregationConfig, items: unknown[], result: AggregationResult): void => {
  const values = items.map((item) => readField(item, agg.column)).filter((val) => val != null);

  switch (agg.function) {
    case 'count': {
      result.count = items.length;
      break;
    }
    case 'sum': {
      result.sum = sumOf(values);
      break;
    }
    case 'avg': {
      const total = sumOf(values);
      result.avg = values.length > 0 ? Math.round((total / values.length) * 100) / 100 : 0;
      break;
    }
    case 'min': {
      result.min = values.length > 0 ? Math.min(...values.map(Number)) : 0;
      break;
    }
    case 'max': {
      result.max = values.length > 0 ? Math.max(...values.map(Number)) : 0;
      break;
    }
    case 'custom': {
      result.custom = agg.customFunction ? agg.customFunction(values) : null;
      break;
    }
    default: {
      break;
    }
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
