export interface AggregationResult {
  count?: number;
  sum?: number;
  avg?: number;
  min?: number;
  max?: number;
  custom?: unknown;
}

export interface GroupedData<T = unknown> {
  key: string;
  value: unknown;
  count: number;
  aggregations: Record<string, AggregationResult>;
  items: T[];
  children?: GroupedData<T>[];
  level: number;
  path: unknown[];
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns -- generic row cells: T is unconstrained, so a field read has no schema at this layer
export const readField = (item: unknown, key: string): unknown =>
  // SAFETY: grouping rows are caller-supplied records indexed by column accessor key; the value is consumed as unknown.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, anti-slop/no-unsafe-dictionary-type -- generic row data has no schema at this layer
  (item as Record<string, unknown>)[key];

/**
 * Bucket `data` by the first grouping column (nullish coalescing, not ||, so
 * falsy values like 0, false, and "" form their own groups), compute each
 * bucket's aggregates with `aggregate`, and recurse into the remaining columns
 * up to `maxDepth`.
 */
export const groupRows = <T>(
  data: T[],
  groupByColumns: string[],
  maxDepth: number,
  aggregate: (items: T[]) => Record<string, AggregationResult>,
): GroupedData<T>[] | null => {
  const [firstColumn] = groupByColumns;
  if (firstColumn === undefined) {
    return null;
  }

  const grouped = new Map<string, { items: T[]; key: unknown; path: unknown[] }>();

  for (const item of data) {
    const firstGroupValue = readField(item, firstColumn);
    // oxlint-disable-next-line typescript/no-base-to-string -- group keys stringify arbitrary row values by design
    const key = String(firstGroupValue ?? 'null');

    if (!grouped.has(key)) {
      grouped.set(key, {
        items: [],
        key: firstGroupValue,
        path: [firstGroupValue],
      });
    }

    grouped.get(key)?.items.push(item);
  }

  return [...grouped.entries()].map(([key, group]) => {
    const groupedItem: GroupedData<T> = {
      key,
      value: group.key,
      count: group.items.length,
      aggregations: aggregate(group.items),
      items: group.items,
      level: 0,
      path: group.path,
    };

    // Recursively group children if more columns
    if (groupByColumns.length > 1 && groupedItem.level < maxDepth - 1) {
      const childGroups = groupRows(group.items, groupByColumns.slice(1), maxDepth, aggregate);
      if (childGroups) {
        groupedItem.children = childGroups.map((child) => ({
          ...child,
          level: child.level + 1,
          path: [group.key, ...child.path],
        }));
      }
    }

    return groupedItem;
  });
};
