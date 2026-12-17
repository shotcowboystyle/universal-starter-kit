import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { toValueArray } from '../../shared/multi-value';
import type { SelectionValue } from '../../shared/multi-value';
import { useLabelCache } from '../../shared/use-label-cache';

interface OptionLike {
  value: string;
  label: string;
  keywords?: string;
}

const SEARCH_DEBOUNCE_MS = 200;

// oxlint-disable-next-line typescript/no-invalid-void-type -- return-position void keeps callbacks that return nothing assignable
type SearchHandler = (query: string) => void | (() => void);

interface ComboboxCoreInput<O extends OptionLike> {
  options: O[];
  value: SelectionValue;
  onValueChange?: (value: string | string[]) => void;
  multiple?: boolean;
  onSearch?: SearchHandler;
  creatable?: boolean;
  // oxlint-disable-next-line typescript/no-invalid-void-type -- return-position void keeps callbacks that return nothing assignable
  onCreate?: (value: string) => O | void;
  searchValue?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/** Derived selection state: sorted labels, the selected option(s), `isSelected` and the dismiss handler. */
const useSelectionState = <O extends OptionLike>({
  options,
  value,
  multiple,
  onValueChange,
}: Pick<ComboboxCoreInput<O>, 'options' | 'value' | 'multiple' | 'onValueChange'>) => {
  const getLabel = useLabelCache(options);

  const selectedValues = useMemo<string[]>(() => {
    if (!multiple) {
      return [];
    }
    const vals = toValueArray(value);
    return vals.toSorted((a, b) => getLabel(a).localeCompare(getLabel(b)));
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- options is a deliberate trigger: the label cache (a ref) refreshes from new options and the sort must re-run
  }, [multiple, value, options, getLabel]);

  const selectedOption = useMemo(
    () => (multiple ? undefined : options.find((option) => option.value === value)),
    [options, value, multiple],
  );

  const selectedOptions = useMemo(() => {
    if (!multiple) {
      return [];
    }
    const selectedSet = new Set(selectedValues);
    return options.filter((o) => selectedSet.has(o.value));
  }, [options, selectedValues, multiple]);

  const isSelected = useCallback(
    (optionValue: string) => (multiple ? selectedValues.includes(optionValue) : optionValue === value),
    [multiple, selectedValues, value],
  );

  const handleDismiss = useCallback(
    (valueToRemove: string) => {
      if (!multiple) {
        return;
      }
      const current = toValueArray(value);
      const next = current.filter((v) => v !== valueToRemove);
      onValueChange?.(next);
    },
    [multiple, value, onValueChange],
  );

  return { getLabel, selectedValues, selectedOption, selectedOptions, isSelected, handleDismiss };
};

/** Controlled-or-internal open state. */
const useOpenState = ({
  open: openProp,
  onOpenChange,
}: Pick<ComboboxCoreInput<OptionLike>, 'open' | 'onOpenChange'>) => {
  const [internalOpen, setInternalOpen] = useState(false);
  // Use external open state when provided (controlled), otherwise use internal state
  const open = openProp ?? internalOpen;
  const setOpen = useCallback(
    (nextOpen: boolean) => {
      if (openProp === undefined) {
        setInternalOpen(nextOpen);
      } else {
        onOpenChange?.(nextOpen);
      }
    },
    [openProp, onOpenChange],
  );
  return { open, setOpen };
};

/** Show the create option when creatable is on and the filter doesn't exactly match an existing option. */
const useCreateOption = <O extends OptionLike>({
  options,
  value,
  onValueChange,
  multiple,
  creatable,
  onCreate,
  filter,
  setOpen,
  clearFilter,
}: {
  options: O[];
  value: SelectionValue;
  onValueChange: ((value: string | string[]) => void) | undefined;
  multiple: boolean | undefined;
  creatable: boolean | undefined;
  // oxlint-disable-next-line typescript/no-invalid-void-type -- return-position void keeps callbacks that return nothing assignable
  onCreate: ((value: string) => O | void) | undefined;
  filter: string;
  setOpen: (open: boolean) => void;
  clearFilter: () => void;
}) => {
  const showCreateOption = useMemo(() => {
    if (!creatable || !filter.trim()) {
      return false;
    }
    const trimmed = filter.trim().toLowerCase();
    return !options.some((o) => o.label.toLowerCase() === trimmed || o.value.toLowerCase() === trimmed);
  }, [creatable, filter, options]);

  const handleCreate = useCallback(() => {
    const typed = filter.trim();
    if (!onCreate || !typed) {
      return;
    }
    const newOption = onCreate(typed);
    if (newOption && multiple) {
      const current = toValueArray(value);
      if (!current.includes(newOption.value)) {
        onValueChange?.([...current, newOption.value]);
      }
    } else if (newOption) {
      onValueChange?.(newOption.value);
    }
    // A void onCreate hands creation to the host (a dialog, a server round
    // trip); a single-value panel left open would sit over that UI.
    if (!multiple) {
      setOpen(false);
    }
    clearFilter();
  }, [onCreate, filter, multiple, value, onValueChange, setOpen, clearFilter]);

  return { showCreateOption, handleCreate };
};

/** Calls `onSearch` (debounced) with the filter while open, running the previous search's cleanup first. */
const useDebouncedSearch = (onSearch: SearchHandler | undefined, open: boolean, filter: string) => {
  const searchCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!onSearch || !open) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the effect returns a cleanup on other paths; a bare return trips consistent-return
      return undefined;
    }
    const timerId = setTimeout(() => {
      searchCleanupRef.current?.();
      const cleanup = onSearch(filter);
      searchCleanupRef.current = cleanup ?? null;
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timerId);
      searchCleanupRef.current?.();
      searchCleanupRef.current = null;
    };
  }, [filter, onSearch, open]);
};

/**
 * Selection, filter, create and async-search state shared by the floating and
 * sheet comboboxes. Each core adds its own layout/keyboard state on top.
 */
export const useComboboxCore = <O extends OptionLike>({
  options,
  value,
  onValueChange,
  multiple,
  onSearch,
  creatable,
  onCreate,
  searchValue,
  open: openProp,
  onOpenChange,
}: ComboboxCoreInput<O>) => {
  const { open, setOpen } = useOpenState({ open: openProp, onOpenChange });
  const [internalFilter, setInternalFilter] = useState('');
  // Use external searchValue when provided, otherwise use internal filter
  const filter = searchValue ?? internalFilter;
  const selection = useSelectionState({ options, value, multiple, onValueChange });
  const clearFilter = useCallback(() => {
    setInternalFilter('');
  }, []);

  const filtered = useMemo(() => {
    if (onSearch || !filter) {
      return options;
    }
    const query = filter.trim().toLowerCase();
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(query) ||
        option.value.toLowerCase().includes(query) ||
        option.keywords?.toLowerCase().includes(query) === true,
    );
  }, [options, filter, onSearch]);

  const { showCreateOption, handleCreate } = useCreateOption({
    options,
    value,
    onValueChange,
    multiple,
    creatable,
    onCreate,
    filter,
    setOpen,
    clearFilter,
  });
  useDebouncedSearch(onSearch, open, filter);

  return { open, setOpen, filter, setInternalFilter, ...selection, filtered, showCreateOption, handleCreate };
};
