interface GroupedOption<O> {
  type: 'option';
  option: O;
  flatIndex: number;
}

interface GroupHeaderItem {
  type: 'header';
  label: string;
}

export type GroupedItem<O> = GroupedOption<O> | GroupHeaderItem;

interface GroupedOptions<O> {
  items: GroupedItem<O>[];
  flatOptions: O[];
}

/**
 * Clusters options under one header per `group` (ungrouped first) and assigns
 * `flatIndex` in render order, so keyboard navigation lands on the row shown.
 */
export const groupOptions = <O extends { group?: string }>(options: O[]): GroupedOptions<O> => {
  const hasGroup = (option: O): option is O & { group: string } => option.group !== undefined && option.group !== '';
  if (!options.some((option) => hasGroup(option))) {
    return {
      items: options.map((option, index) => ({ type: 'option' as const, option, flatIndex: index })),
      flatOptions: options,
    };
  }

  // Separate ungrouped options and bucket the rest by group label
  const ungrouped: O[] = [];
  const groups = new Map<string, O[]>();
  for (const option of options) {
    if (!hasGroup(option)) {
      ungrouped.push(option);
      continue;
    }
    const bucket = groups.get(option.group);
    if (bucket === undefined) {
      groups.set(option.group, [option]);
    } else {
      bucket.push(option);
    }
  }

  const items: GroupedItem<O>[] = [];
  const flatOptions: O[] = [];
  const addOption = (option: O) => {
    items.push({ type: 'option', option, flatIndex: flatOptions.length });
    flatOptions.push(option);
  };

  for (const option of ungrouped) {
    addOption(option);
  }
  for (const [groupLabel, members] of groups) {
    items.push({ type: 'header', label: groupLabel });
    for (const option of members) {
      addOption(option);
    }
  }

  return { items, flatOptions };
};
