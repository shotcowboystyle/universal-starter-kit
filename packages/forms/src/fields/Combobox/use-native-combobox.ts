import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, KeyboardEvent, SetStateAction } from 'react';

import { groupOptions } from '../../shared/group-options';
import { toValueArray } from '../../shared/multi-value';
import { orderOptionsBySelected } from '../selected-order';

import { commitDecision, edgeIndex, isCommitKey, navKeyAction, stepActiveIndex } from './combobox-keys';
import type { ComboboxOption, FloatingComboboxCoreProps } from './combobox-types';
import { listenForPanelKeys } from './panel-keys';
import { useComboboxCore } from './use-combobox-core';

type SetActiveIndex = Dispatch<SetStateAction<number | null>>;

/** Selection, filter and create state for the sheet, with selected rows first while the query is empty. */
const useNativeModel = (props: FloatingComboboxCoreProps) => {
  const { options, value, onValueChange, multiple, onSearch, creatable, onCreate, searchValue, selectedOrder } = props;
  const core = useComboboxCore({
    value,
    searchValue,
    options,
    open: props.open,
    onValueChange,
    onSearch,
    onOpenChange: props.onOpenChange,
    onCreate,
    multiple,
    creatable,
  });
  const { filter, filtered } = core;

  // Selected item(s) at top when filter empty (single + multi); `stable` never rearranges
  const sortedFiltered = useMemo(() => {
    if (filter.trim()) {
      return filtered;
    }
    return orderOptionsBySelected(filtered, toValueArray(value), selectedOrder);
  }, [filtered, value, filter, selectedOrder]);

  // Same grouping the floating core uses (`groupOptions`): rows cluster by group so each
  // group gets exactly ONE header. `activeIndex` indexes `navigableOptions`, which IS the
  // render order, so arrows still land on the row the user sees.
  const { flatOptions: navigableOptions } = useMemo(() => groupOptions(sortedFiltered), [sortedFiltered]);
  return { ...core, navigableOptions };
};

type NativeModel = ReturnType<typeof useNativeModel>;

interface HighlightInput {
  model: NativeModel;
  hideSearch?: boolean;
  listRef: { current: HTMLElement | null };
  searchInputRef: { current: HTMLInputElement | null };
}

/** The highlighted row and keyboard ring, re-homed to the first row on open and on every new query. */
const useNativeHighlight = ({ model, hideSearch, listRef, searchInputRef }: HighlightInput) => {
  const { open, filter, setInternalFilter } = model;
  const [activeIndex, setActiveIndex] = useState<number | null>(0);
  const [listKeyboardRing, setListKeyboardRing] = useState(false);
  const setKeyboardNav = useCallback((next: boolean) => {
    setListKeyboardRing((prev) => (prev === next ? prev : next));
  }, []);

  useEffect(() => {
    if (open) {
      // oxlint-disable-next-line react-doctor/no-adjust-state-on-prop-change -- open/close resets the transient panel state (highlight, filter, keyboard ring) in lock-step with `open`, which may be parent-controlled
      setActiveIndex(0);
      requestAnimationFrame(() => (hideSearch ? listRef.current?.focus() : searchInputRef.current?.focus()));
    } else {
      setInternalFilter('');
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- runs on open toggles only; hideSearch just picks the focus target at open time
  }, [open]);

  useEffect(() => {
    if (open) {
      // oxlint-disable-next-line react-doctor/no-adjust-state-on-prop-change -- a new query re-homes the highlight to the first row
      setActiveIndex(0);
    }
  }, [filter, open]);

  return { activeIndex, setActiveIndex, listKeyboardRing, setKeyboardNav };
};

type NativeHighlight = ReturnType<typeof useNativeHighlight>;

/**
 * Arrow/j/k/Home/End row navigation shared by the sheet's search field and list.
 * Returns whether the key was handled; `onStep` runs before an arrow moves the highlight.
 */
const navigateByKey = (
  e: KeyboardEvent,
  totalItems: number,
  setKeyboardNav: (next: boolean) => void,
  setActiveIndex: SetActiveIndex,
  onStep?: () => void,
): boolean => {
  const action = navKeyAction(e.key);
  if (action === undefined) {
    return false;
  }
  e.preventDefault();
  setKeyboardNav(true);
  if (action === 'home' || action === 'end') {
    setActiveIndex(edgeIndex(action, totalItems));
    return true;
  }
  onStep?.();
  setActiveIndex((prev) => stepActiveIndex(prev, action === 'down', totalItems));
  return true;
};

interface CommitInput {
  props: FloatingComboboxCoreProps;
  model: NativeModel;
  highlight: NativeHighlight;
  listRef: { current: HTMLElement | null };
}

/** Picking rows and the sheet's keyboard commands (search field, list and document-level Enter/Space/Escape). */
const useNativeCommit = ({ props, model, highlight, listRef }: CommitInput) => {
  const { value, onValueChange, multiple, onBlur } = props;
  const { open, setOpen, showCreateOption, navigableOptions, handleCreate } = model;
  const { activeIndex, setActiveIndex, setKeyboardNav } = highlight;
  const totalItems = navigableOptions.length + (showCreateOption ? 1 : 0);

  const handleSelect = useCallback(
    (option: ComboboxOption) => {
      if (!multiple) {
        onValueChange?.(option.value);
        setOpen(false);
        return;
      }
      const current = toValueArray(value);
      onValueChange?.(
        current.includes(option.value) ? current.filter((v) => v !== option.value) : [...current, option.value],
      );
    },
    [onValueChange, multiple, value, setOpen],
  );

  // Enter/Space on the highlighted row: create, or select (and close unless a multi-select Space).
  const commitActive = useCallback(
    (key: string): boolean => {
      const decision = commitDecision({
        key,
        activeIndex,
        optionCount: navigableOptions.length,
        showCreateOption,
        multiple,
        hasSelectedSinceOpen: false,
      });
      if (decision.type === 'close') {
        return false;
      }
      if (decision.type === 'create') {
        handleCreate();
        return true;
      }
      handleSelect(navigableOptions[decision.index]);
      if (decision.close) {
        setOpen(false);
      }
      return true;
    },
    [activeIndex, navigableOptions, showCreateOption, multiple, handleCreate, handleSelect, setOpen],
  );

  const handleSearchKeyDown = useCallback(
    (e: KeyboardEvent) => {
      navigateByKey(e, totalItems, setKeyboardNav, setActiveIndex, () => {
        listRef.current?.focus();
      });
    },
    [totalItems, setKeyboardNav, setActiveIndex, listRef],
  );

  const handleListKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (totalItems === 0 || navigateByKey(e, totalItems, setKeyboardNav, setActiveIndex)) {
        return;
      }
      if (isCommitKey(e.key)) {
        e.preventDefault();
        commitActive(e.key);
      }
    },
    [totalItems, setKeyboardNav, setActiveIndex, commitActive],
  );

  // Document-level Enter/Space/Escape (catches keys when focus is on the search field or the list)
  useEffect(() => {
    if (!open) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the effect returns a cleanup on other paths; a bare return trips consistent-return
      return undefined;
    }
    return listenForPanelKeys(() => true, {
      stopEscape: false,
      onEscape: () => {
        setOpen(false);
      },
      onCommit: (key) => {
        if (!commitActive(key)) {
          setOpen(false);
        }
      },
    });
  }, [open, commitActive, setOpen]);

  const handleOpenChange = useCallback(
    (val: boolean) => {
      setOpen(val);
      if (!val) {
        onBlur?.();
      }
    },
    [onBlur, setOpen],
  );

  return { handleSelect, handleSearchKeyDown, handleListKeyDown, handleOpenChange };
};

/** Everything the sheet combobox's views read. */
export const useNativeCombobox = (props: FloatingComboboxCoreProps) => {
  const listRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const model = useNativeModel(props);
  const highlight = useNativeHighlight({ model, hideSearch: props.hideSearch, listRef, searchInputRef });
  const commit = useNativeCommit({ props, model, highlight, listRef });
  return { model, highlight, commit, listRef, searchInputRef };
};

export type NativeCombobox = ReturnType<typeof useNativeCombobox>;
