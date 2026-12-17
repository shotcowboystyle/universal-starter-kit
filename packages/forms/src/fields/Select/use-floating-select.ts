import { useTypeahead } from '@floating-ui/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, UIEvent } from 'react';

import { useFieldDescribedBy } from '../../FieldLayout';
import { useFloatingPanel, panelTransition } from '../../FloatingPanel';
import { applyPanelScroll, resetPanelGrow, usePanelGrowRefs } from '../../FloatingPanel/panel-grow';
import { groupOptions } from '../../shared/group-options';
import { toggleMultiValue, toValueArray } from '../../shared/multi-value';
import { useDragScroll } from '../../shared/use-drag-scroll';
import { useLabelCache } from '../../shared/use-label-cache';
import { useListboxInteractions } from '../../shared/use-listbox-interactions';
import { scrollRowIntoView } from '../scroll-row-into-view';
import { orderOptionsBySelected } from '../selected-order';

import { placeSelectOverlay } from './place-select-overlay';
import type { FloatingSelectCoreProps, OverlayStyle, SelectOption } from './select-types';

/** Label cache, sorted multi-value list and chip-dismiss handler shared by the floating and sheet cores. */
export const useSelectedValues = ({
  options,
  value,
  multiple,
  onValueChange,
}: Pick<FloatingSelectCoreProps, 'options' | 'value' | 'multiple' | 'onValueChange'>) => {
  const getLabel = useLabelCache(options);

  const selectedValues = useMemo<string[]>(() => {
    if (!multiple) {
      return [];
    }
    return toValueArray(value).toSorted((a, b) => getLabel(a).localeCompare(getLabel(b)));
  }, [multiple, value, getLabel]);

  const handleDismiss = useCallback(
    (valueToRemove: string) => {
      if (!multiple) {
        return;
      }
      const next = toValueArray(value).filter((v) => v !== valueToRemove);
      onValueChange?.(next);
    },
    [multiple, value, onValueChange],
  );

  return { getLabel, selectedValues, handleDismiss };
};

type SelectModelInput = Pick<
  FloatingSelectCoreProps,
  'options' | 'value' | 'multiple' | 'selectedOrder' | 'onValueChange'
>;

/** Options as the list shows them: grouped rows, the chosen row, label cache and the sorted multi-select order. */
const useSelectModel = ({ options, value, multiple, selectedOrder, onValueChange }: SelectModelInput) => {
  const { getLabel, selectedValues, handleDismiss } = useSelectedValues({ options, value, multiple, onValueChange });

  // Group options for rendering with headers
  const { items: groupedItems, flatOptions } = useMemo(() => groupOptions(options), [options]);

  const selectedIndex = useMemo(
    () => (multiple ? -1 : options.findIndex((option) => option.value === value)),
    [options, value, multiple],
  );
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;
  const isSelected = useCallback(
    (optionValue: string) => (multiple ? selectedValues.includes(optionValue) : optionValue === value),
    [multiple, selectedValues, value],
  );

  // oxlint-disable-next-line react-doctor/rerender-lazy-ref-init -- cheap map over the options; the effect below keeps it current
  const listContentRef = useRef<(string | null)[]>(options.map((option) => option.label));
  useEffect(() => {
    listContentRef.current = options.map((option) => option.label);
  }, [options]);

  const sortedOptionsRef = useRef<SelectOption[]>(options);
  const readSortedOptions = useCallback(() => sortedOptionsRef.current, []);
  const computeSortedOptions = useCallback(() => {
    if (!multiple) {
      sortedOptionsRef.current = options;
      return;
    }
    sortedOptionsRef.current = orderOptionsBySelected(options, toValueArray(value), selectedOrder);
  }, [options, value, multiple, selectedOrder]);

  return {
    getLabel,
    selectedValues,
    handleDismiss,
    groupedItems,
    flatOptions,
    selectedIndex,
    selectedOption,
    isSelected,
    listContentRef,
    sortedOptionsRef,
    readSortedOptions,
    computeSortedOptions,
  };
};

type SelectModel = ReturnType<typeof useSelectModel>;

/** Guards against the opening gesture's release (or a drag's) picking a row. */
const useSelectPressGuard = (open: boolean) => {
  const allowSelectRef = useRef(false);
  const allowMouseUpRef = useRef(true);
  const selectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleDragEnd = useCallback(() => {
    // The following mouseup finishes scrolling; it must not pick a row.
    allowSelectRef.current = false;
    allowMouseUpRef.current = false;
    if (selectTimeoutRef.current !== null) {
      clearTimeout(selectTimeoutRef.current);
    }
    selectTimeoutRef.current = setTimeout(() => {
      allowSelectRef.current = true;
      allowMouseUpRef.current = true;
    }, 0);
  }, []);

  useLayoutEffect(() => {
    if (open) {
      allowMouseUpRef.current = false;
      selectTimeoutRef.current = setTimeout(() => {
        allowSelectRef.current = true;
        allowMouseUpRef.current = true;
      }, 300);
      return () => {
        if (selectTimeoutRef.current !== null) {
          clearTimeout(selectTimeoutRef.current);
        }
      };
    }
    allowSelectRef.current = false;
    allowMouseUpRef.current = true;
    // oxlint-disable-next-line unicorn/no-useless-undefined -- the effect returns a cleanup on the open path; a bare return trips consistent-return
    return undefined;
  }, [open]);

  return { allowSelectRef, allowMouseUpRef, selectTimeoutRef, handleDragEnd };
};

interface OverlayInput {
  open: boolean;
  setOpen: (open: boolean) => void;
  disabled: boolean | undefined;
  model: Pick<SelectModel, 'selectedIndex' | 'computeSortedOptions'>;
  optionCount: number;
  handleDragEnd: () => void;
  listItemsRef: { current: (HTMLElement | null)[] };
}

/** The floating panel, its drag-scroll, and the imperative pass that pins/grows it over the trigger. */
const useSelectOverlay = ({
  open,
  setOpen,
  disabled,
  model,
  optionCount,
  handleDragEnd,
  listItemsRef,
}: OverlayInput) => {
  const { selectedIndex, computeSortedOptions } = model;
  const overlayStyle = useRef<OverlayStyle | null>(null);
  const programmaticScrollRef = useRef(0);
  const growRefs = usePanelGrowRefs();
  const repositionRef = useRef<(() => void) | null>(null);

  const panel = useFloatingPanel({
    open,
    onOpenChange: setOpen,
    disabled,
    repositionRef,
    wheelGrowRef: selectedIndex >= 0 ? growRefs.grownRef : undefined,
    onBeforeOpen: () => {
      computeSortedOptions();
      overlayStyle.current = null;
      resetPanelGrow(growRefs);
      programmaticScrollRef.current = 0;
    },
  });

  const { refs: panelRefs, triggerRef, initializingRef, arrowScrollDirRef, updateArrows, placement } = panel;

  const { scrollRef: dragScrollRef, dragProps } = useDragScroll({ direction: 'vertical', onDragEnd: handleDragEnd });

  // Sync drag scroll ref with floating ref
  useEffect(() => {
    if (panelRefs.floating.current) {
      dragScrollRef.current = panelRefs.floating.current;
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- keyed on the floating node itself: it is attached after mount, and a ref's .current is the only signal
  }, [panelRefs.floating.current, dragScrollRef]);

  const repositionOverlay = useCallback(() => {
    const dropdownElement = panelRefs.floating.current;
    const selectedItem = listItemsRef.current[Math.max(selectedIndex, 0)];
    const trigger = triggerRef.current;
    if (!dropdownElement || !selectedItem || !trigger) {
      return;
    }

    const isInitial = initializingRef.current;
    if (isInitial) {
      dropdownElement.style.transition = 'none';
    }

    placeSelectOverlay({
      dropdown: dropdownElement,
      trigger,
      selectedItem,
      selectedIndex,
      isDropup: placement.startsWith('top'),
      growRefs,
      overlayStyle,
      programmaticScroll: programmaticScrollRef,
    });

    initializingRef.current = false;

    void dropdownElement.offsetHeight;
    if (isInitial) {
      dropdownElement.style.transition = panelTransition;
    }
    requestAnimationFrame(() => {
      updateArrows(dropdownElement);
      requestAnimationFrame(() => {
        updateArrows(dropdownElement);
      });
    });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- optionCount re-pins the overlay when the row count changes even though the body never reads it
  }, [selectedIndex, panelRefs, updateArrows, placement, optionCount, triggerRef, initializingRef]);

  repositionRef.current = repositionOverlay;

  useLayoutEffect(() => {
    if (!open || !panel.mounted) {
      return;
    }
    repositionOverlay();
  }, [open, panel.mounted, selectedIndex, repositionOverlay, panel.y]);

  const handleScroll = useCallback(
    (event: UIEvent) => {
      const el = event.target;
      if (!(el instanceof HTMLElement)) {
        return;
      }
      updateArrows(el);
      const programmatic = programmaticScrollRef.current > 0;
      if (programmatic) {
        programmaticScrollRef.current -= 1;
      }
      applyPanelScroll({
        element: el,
        isFill: false,
        initializing: initializingRef.current || programmatic,
        arrowScrollDirRef,
        refs: growRefs,
        reposition: repositionOverlay,
      });
    },
    [updateArrows, repositionOverlay, initializingRef, arrowScrollDirRef, growRefs],
  );

  return { panel, dragProps, overlayStyle, handleScroll };
};

type SelectPanel = ReturnType<typeof useSelectOverlay>['panel'];

interface ActiveInput {
  open: boolean;
  selectedIndex: number;
  panel: SelectPanel;
  listItemsRef: { current: (HTMLElement | null)[] };
}

/** The highlighted row: reset to the selection on open, kept in view and focused as it moves. */
const useSelectActive = ({ open, selectedIndex, panel, listItemsRef }: ActiveInput) => {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [controlledScrolling, setControlledScrolling] = useState(false);
  const { refs: panelRefs, updateArrows } = panel;

  useEffect(() => {
    if (open) {
      // oxlint-disable-next-line react/set-state-in-effect -- the highlighted row must reset to the selection whenever the listbox opens; open is driven by floating-ui so there is no event to hang this on
      setActiveIndex(Math.max(selectedIndex, 0));
    } else {
      // oxlint-disable-next-line react-doctor/no-adjust-state-on-prop-change -- clearing keyboard highlight state when the listbox closes
      setActiveIndex(null);
      // oxlint-disable-next-line react-doctor/no-adjust-state-on-prop-change -- same close-time reset as the highlight above
      setControlledScrolling(false);
    }
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!open || activeIndex == null) {
      return;
    }
    const floatingElement = panelRefs.floating.current;
    const itemElement = listItemsRef.current[activeIndex];
    if (controlledScrolling && floatingElement && itemElement) {
      scrollRowIntoView(floatingElement, itemElement);
    }
    requestAnimationFrame(() => {
      listItemsRef.current[activeIndex]?.focus({ preventScroll: true });
      if (floatingElement) {
        updateArrows(floatingElement);
      }
    });
  }, [open, controlledScrolling, activeIndex, panelRefs, updateArrows, listItemsRef]);

  return { activeIndex, setActiveIndex, setControlledScrolling };
};

interface InteractionsInput {
  open: boolean;
  panel: SelectPanel;
  model: Pick<SelectModel, 'listContentRef' | 'selectedIndex'>;
  options: SelectOption[];
  activeIndex: number | null;
  setActiveIndex: (index: number) => void;
  listItemsRef: { current: (HTMLElement | null)[] };
  onValueChange: ((value: string | string[]) => void) | undefined;
}

/** floating-ui typeahead + listbox interaction props for the trigger, panel and rows. */
const useSelectInteractions = ({
  open,
  panel,
  model,
  options,
  activeIndex,
  setActiveIndex,
  listItemsRef,
  onValueChange,
}: InteractionsInput) => {
  const { selectedIndex, listContentRef } = model;
  const stateRef = useRef({ isTyping: false });
  const onMatch = useCallback(
    (index: number) => {
      if (open) {
        setActiveIndex(index);
      } else {
        const matchedOption = options[index];
        if (matchedOption != null) {
          onValueChange?.(matchedOption.value);
        }
      }
    },
    [open, options, onValueChange, setActiveIndex],
  );

  const typeahead = useTypeahead(panel.context, {
    listRef: listContentRef,
    onMatch,
    selectedIndex: selectedIndex >= 0 ? selectedIndex : undefined,
    activeIndex,
    onTypingChange: (typing) => {
      stateRef.current.isTyping = typing;
    },
  });

  const interactions = useListboxInteractions(
    panel.context,
    {
      listRef: listItemsRef,
      activeIndex: activeIndex ?? 0,
      selectedIndex: selectedIndex >= 0 ? selectedIndex : undefined,
      onNavigate: (index) => {
        if (index !== null) {
          setActiveIndex(index);
        }
      },
    },
    [typeahead],
  );

  return { ...interactions, stateRef };
};

interface CommitInput {
  value: FloatingSelectCoreProps['value'];
  multiple: boolean | undefined;
  onValueChange: FloatingSelectCoreProps['onValueChange'];
  onBlur: FloatingSelectCoreProps['onBlur'];
  setOpen: (open: boolean) => void;
  sortedOptionsRef: { current: SelectOption[] };
}

/** Picking a row: toggles (with shift-range) in multi-select, commits and closes in single-select. */
const useSelectCommit = ({ value, multiple, onValueChange, onBlur, setOpen, sortedOptionsRef }: CommitInput) => {
  const lastSelectedIndexRef = useRef<number | null>(null);
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const handleSelect = useCallback(
    (index: number, event?: MouseEvent) => {
      const displayOptions = sortedOptionsRef.current;
      const option = displayOptions[index];
      if (option == null) {
        return;
      }
      if (multiple) {
        const { next, anchor } = toggleMultiValue({
          current: toValueArray(valueRef.current),
          rows: displayOptions,
          index,
          optionValue: option.value,
          anchor: lastSelectedIndexRef.current,
          shiftKey: event?.shiftKey === true,
        });
        onValueChange?.(next);
        lastSelectedIndexRef.current = anchor;
      } else {
        onValueChange?.(option.value);
        setOpen(false);
        onBlur?.();
      }
    },
    [onValueChange, onBlur, multiple, setOpen, sortedOptionsRef],
  );

  const handleSelectByOption = useCallback(
    (option: SelectOption) => {
      const index = sortedOptionsRef.current.findIndex((o) => o.value === option.value);
      if (index !== -1) {
        handleSelect(index);
      }
    },
    [handleSelect, sortedOptionsRef],
  );

  return { handleSelect, handleSelectByOption };
};

/** Everything the floating select's trigger and list read: model, panel, highlight, interactions and commit. */
export const useFloatingSelect = (props: FloatingSelectCoreProps) => {
  const { options, value, multiple, onValueChange, onBlur, disabled } = props;
  const [open, setOpen] = useState(false);
  const describedBy = useFieldDescribedBy();
  const model = useSelectModel(props);
  const pressGuard = useSelectPressGuard(open);
  const listItemsRef = useRef<(HTMLElement | null)[]>([]);
  const { panel, dragProps, overlayStyle, handleScroll } = useSelectOverlay({
    open,
    setOpen,
    disabled,
    model,
    optionCount: options.length,
    handleDragEnd: pressGuard.handleDragEnd,
    listItemsRef,
  });
  const active = useSelectActive({ open, selectedIndex: model.selectedIndex, panel, listItemsRef });
  const interactions = useSelectInteractions({
    open,
    panel,
    model,
    options,
    activeIndex: active.activeIndex,
    setActiveIndex: active.setActiveIndex,
    listItemsRef,
    onValueChange,
  });
  const commit = useSelectCommit({
    value,
    multiple,
    onValueChange,
    onBlur,
    setOpen,
    sortedOptionsRef: model.sortedOptionsRef,
  });

  return {
    open,
    setOpen,
    describedBy,
    model,
    pressGuard,
    listItemsRef,
    panel,
    dragProps,
    overlayStyle,
    handleScroll,
    active,
    interactions,
    commit,
  };
};

export type FloatingSelect = ReturnType<typeof useFloatingSelect>;
