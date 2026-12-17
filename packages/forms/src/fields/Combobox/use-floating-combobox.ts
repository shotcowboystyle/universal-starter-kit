import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, UIEvent } from 'react';

import { panelTransition, panelViewportPadding, useFloatingPanel } from '../../FloatingPanel';
import { groupOptions } from '../../shared/group-options';
import { toggleMultiValue, toValueArray } from '../../shared/multi-value';
import { useDragScroll } from '../../shared/use-drag-scroll';
import { useListboxInteractions } from '../../shared/use-listbox-interactions';

import { commitDecision, edgeIndex, isCommitKey, navKeyAction, stepActiveIndex, vimKeyAction } from './combobox-keys';
import { createFirstOpenOrder, resetFirstOpenOrder, sortForOpenList } from './combobox-order';
import { scrollAdjustment } from './combobox-overlay';
import type { ComboboxOption, FloatingComboboxCoreProps } from './combobox-types';
import { elementWithin, hoveredRowIndex } from './hovered-row';
import { canLoadMore, isNearListEnd, loadMoreStep } from './load-more';
import { isNode, listenForPanelKeys } from './panel-keys';
import { createOverlayState, placeOverlay, resetOverlayState, withGrowConstraint } from './place-overlay';
import { resumesPointerMode } from './pointer-mode';
import { useComboboxCore } from './use-combobox-core';
import { useLatest } from './use-latest';

/** Buffer so we scroll before the item hits the scroll-arrow gradient (28px) */
const SCROLL_ARROW_BUFFER = 28;
/** A pointer move this soon after a keyboard step is the list scrolling under a still cursor, not the user. */
const KEYBOARD_GRACE_MS = 200;

// ── Model ─────────────────────────────────────────────────────

/** Selection, filter and create state plus the rows to show, grouped and in navigation order. */
export const useComboboxModel = (props: FloatingComboboxCoreProps) => {
  const { options, value, onValueChange, multiple, onSearch, creatable, onCreate, searchValue, selectedOrder } = props;
  const core = useComboboxCore({
    options,
    value,
    onValueChange,
    multiple,
    onSearch,
    creatable,
    onCreate,
    searchValue,
    open: props.open,
    onOpenChange: props.onOpenChange,
  });
  const { open, filter, filtered, setInternalFilter } = core;
  const order = useMemo(() => createFirstOpenOrder(), []);
  const sortedFiltered = useMemo(
    () => sortForOpenList(order, { filtered, filter, open, multiple, value, selectedOrder }),
    [order, filtered, filter, open, multiple, value, selectedOrder],
  );

  // Group for render. `activeIndex` indexes `navigableOptions` — selectable
  // rows in that same order — not `sortedFiltered`. `groupOptions`
  // clusters by group and assigns `flatIndex` on the reordered list; keeping
  // activeIndex on sortedFiltered while rendering headers silently breaks
  // ArrowUp/ArrowDown.
  const { items: groupedItems, flatOptions: navigableOptions } = useMemo(
    () => groupOptions(sortedFiltered),
    [sortedFiltered],
  );

  useEffect(() => {
    if (!open) {
      resetFirstOpenOrder(order);
      setInternalFilter('');
    }
  }, [open, order, setInternalFilter]);

  return { ...core, groupedItems, navigableOptions };
};

export type ComboboxModel = ReturnType<typeof useComboboxModel>;

// ── Keyboard / pointer modality ───────────────────────────────

interface Pointer {
  x: number;
  y: number;
}

/** Tracks whether the highlight follows the keyboard or the pointer, so a still cursor never steals it. */
export const useListKeyboard = () => {
  const keyboardNavRef = useRef(false);
  const [listKeyboardRing, setListKeyboardRing] = useState(false);
  const setKeyboardNav = useCallback((next: boolean) => {
    keyboardNavRef.current = next;
    setListKeyboardRing((prev) => (prev === next ? prev : next));
  }, []);
  const lastPointerRef = useRef<Pointer | null>(null);
  const currentPointerRef = useRef<Pointer>({ x: 0, y: 0 });
  const lastKeyboardStepRef = useRef(0);

  const markKeyboardNav = useCallback(() => {
    setKeyboardNav(true);
    lastKeyboardStepRef.current = Date.now();
  }, [setKeyboardNav]);

  /** A keyboard step also pins the pointer where it is, so only a real mouse move hands the highlight back. */
  const markKeyboardStep = useCallback(() => {
    markKeyboardNav();
    lastPointerRef.current = { ...currentPointerRef.current };
  }, [markKeyboardNav]);

  const trackPointer = useCallback((x: number, y: number) => {
    currentPointerRef.current = { x, y };
  }, []);

  /** (0,0) is the default before any mousemove, which counts as "no position". */
  const readPointer = useCallback((): Pointer | null => {
    const { x, y } = currentPointerRef.current;
    return x > 0 || y > 0 ? currentPointerRef.current : null;
  }, []);

  const isKeyboardNav = useCallback(() => keyboardNavRef.current, []);

  /** A genuine pointer move (not one right after a key step) returns the list to pointer mode. */
  const notePointerMove = useCallback(
    (x: number, y: number) => {
      if (
        !resumesPointerMode(
          lastPointerRef.current,
          { x, y },
          Date.now() - lastKeyboardStepRef.current,
          KEYBOARD_GRACE_MS,
        )
      ) {
        return;
      }
      lastPointerRef.current = { x, y };
      setKeyboardNav(false);
    },
    [setKeyboardNav],
  );

  const forgetPointer = useCallback(() => {
    lastPointerRef.current = null;
  }, []);

  return {
    listKeyboardRing,
    setKeyboardNav,
    markKeyboardNav,
    markKeyboardStep,
    trackPointer,
    readPointer,
    isKeyboardNav,
    notePointerMove,
    forgetPointer,
  };
};

export type ListKeyboard = ReturnType<typeof useListKeyboard>;

// ── Panel placement and scrolling ─────────────────────────────

interface PlacementInput {
  open: boolean;
  setOpen: (open: boolean) => void;
  onBlur?: (...args: never[]) => void;
  disabled?: boolean;
  popoverWidth?: number;
  multiple?: boolean;
  filter: string;
  rowCount: number;
  loading?: boolean;
  listScrollRef: { current: HTMLElement | null };
}

/** The floating panel plus the imperative pass that sizes it against the trigger. */
const usePanelPlacement = ({
  open,
  setOpen,
  onBlur,
  disabled,
  popoverWidth,
  multiple,
  filter,
  rowCount,
  loading,
  listScrollRef,
}: PlacementInput) => {
  const grownRef = useRef(false);
  const repositionRef = useRef<(() => void) | null>(null);
  const state = useMemo(() => createOverlayState(), []);
  const live = useLatest({ filter, multiple });

  const panel = useFloatingPanel({
    open,
    onOpenChange: (nextOpen) => {
      setOpen(nextOpen);
      if (!nextOpen) {
        onBlur?.();
      }
    },
    disabled,
    repositionRef,
    wheelGrowRef: grownRef,
    scrollBoundaryRef: listScrollRef,
    middleware: [],
    useAutoUpdate: false,
    onBeforeOpen: () => {
      resetOverlayState(state);
      grownRef.current = false;
    },
  });
  const { refs: panelRefs, triggerRef: panelTriggerRef, updateArrows, placement, mounted } = panel;

  const repositionOverlay = useCallback(
    (source: 'filter' | 'wheel' | 'init') => {
      const dropdown = panelRefs.floating.current;
      const trigger = panelTriggerRef.current;
      if (!dropdown || !trigger) {
        return;
      }
      // Cover ruling. A single-value Combobox covers its trigger: the trigger
      // shows one label, and the panel replaces it in place (macOS-style
      // aligned listbox). A MULTI-select trigger carries live state — the
      // selected chips and the query you are typing — so a panel drawn over it
      // hides the very thing you are editing; it attaches flush below instead.
      placeOverlay({
        source,
        dropdown,
        trigger,
        listScroll: listScrollRef.current,
        popoverWidth,
        isDropup: placement.startsWith('top'),
        coversTrigger: !live.current.multiple,
        typed: live.current.filter.length > 0,
        padding: panelViewportPadding,
        transition: panelTransition,
        state,
        refreshArrows: () => {
          if (listScrollRef.current) {
            updateArrows(listScrollRef.current);
          }
        },
      });
    },
    // oxlint-disable-next-line react/preserve-manual-memoization -- repositionOverlay reads refs and writes DOM imperatively; the manual memo keeps its identity stable for the layout effect
    [placement, updateArrows, popoverWidth, panelRefs, panelTriggerRef, listScrollRef, live, state],
  );

  // oxlint-disable-next-line react/refs -- the panel reads this on wheel events and during its own layout effects, so it must be current as soon as this render commits
  repositionRef.current = () => {
    repositionOverlay('wheel');
  };

  useLayoutEffect(() => {
    if (!open || !mounted) {
      return;
    }
    grownRef.current = false;
    repositionOverlay('filter');
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- rowCount and loading are re-measure triggers for the panel height
  }, [open, mounted, rowCount, loading, repositionOverlay]);

  /** Grow the panel after a scroll toward `direction`, without growing back the way the user came. */
  const growToward = useCallback(
    (direction: 'up' | 'down') => {
      withGrowConstraint(state, direction === 'down' ? 'no-down' : 'no-up', () => {
        repositionOverlay('wheel');
      });
    },
    [state, repositionOverlay],
  );

  return { panel, growToward };
};

interface LoadMoreInput {
  onLoadMore?: () => void;
  hasMore?: boolean;
  loading?: boolean;
}

/** Fires `onLoadMore` once each time the list is scrolled near its end. */
const useLoadMoreOnScroll = ({ onLoadMore, hasMore, loading }: LoadMoreInput) => {
  const triggeredRef = useRef(false);
  const enabled = canLoadMore({ onLoadMore, hasMore, loading });
  return useCallback(
    (element: HTMLElement) => {
      const step = loadMoreStep({ enabled, nearEnd: isNearListEnd(element), triggered: triggeredRef.current });
      triggeredRef.current = step.triggered;
      if (step.call) {
        onLoadMore?.();
      }
    },
    [enabled, onLoadMore],
  );
};

type PanelHandle = ReturnType<typeof useFloatingPanel>;

interface PanelScrollInput extends LoadMoreInput {
  panel: PanelHandle;
  open: boolean;
  hideSearch?: boolean;
  filtered: ComboboxOption[];
  listScrollRef: { current: HTMLElement | null };
  searchInputRef: { current: HTMLInputElement | null };
  growToward: (direction: 'up' | 'down') => void;
}

/** List scrolling: arrow refresh, pagination, drag-to-scroll, and focusing the search box on open. */
const usePanelScroll = ({
  panel,
  open,
  hideSearch,
  filtered,
  listScrollRef,
  searchInputRef,
  growToward,
  onLoadMore,
  hasMore,
  loading,
}: PanelScrollInput) => {
  const { arrowScrollDirRef, updateArrows, mounted } = panel;
  const { scrollRef: dragScrollRef, dragProps } = useDragScroll({ direction: 'vertical' });
  const checkLoadMore = useLoadMoreOnScroll({ onLoadMore, hasMore, loading });

  // Sync drag scroll ref with list scroll ref
  useEffect(() => {
    if (listScrollRef.current) {
      dragScrollRef.current = listScrollRef.current;
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `open` re-syncs once the list mounts; react-hooks requires dragScrollRef because it comes from a custom hook
  }, [open, dragScrollRef, listScrollRef]);

  useEffect(() => {
    if (open && mounted && !hideSearch) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [open, mounted, hideSearch, searchInputRef]);

  const handleListScroll = useCallback(
    (event: UIEvent<HTMLElement>) => {
      const element = event.currentTarget;
      updateArrows(element);
      const arrowDir = arrowScrollDirRef.current;
      if (arrowDir) {
        arrowScrollDirRef.current = null;
        growToward(arrowDir);
        return;
      }
      checkLoadMore(element);
    },
    [updateArrows, arrowScrollDirRef, growToward, checkLoadMore],
  );

  useEffect(() => {
    if (!open) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the effect returns a cleanup on other paths; a bare return trips consistent-return
      return undefined;
    }
    const frame = requestAnimationFrame(() => {
      if (listScrollRef.current) {
        updateArrows(listScrollRef.current);
      }
    });
    return () => {
      cancelAnimationFrame(frame);
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- filtered is a trigger: a new list needs its scroll arrows re-measured
  }, [open, filtered, updateArrows, listScrollRef]);

  return { handleListScroll, dragProps };
};

interface ComboboxPanelInput extends LoadMoreInput {
  model: ComboboxModel;
  onBlur?: (...args: never[]) => void;
  disabled?: boolean;
  popoverWidth?: number;
  multiple?: boolean;
  hideSearch?: boolean;
}

export const useComboboxPanel = ({
  model,
  onBlur,
  disabled,
  popoverWidth,
  multiple,
  hideSearch,
  onLoadMore,
  hasMore,
  loading,
}: ComboboxPanelInput) => {
  const { open, setOpen, filter, filtered } = model;
  const listScrollRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const { panel, growToward } = usePanelPlacement({
    open,
    setOpen,
    onBlur,
    disabled,
    popoverWidth,
    multiple,
    filter,
    rowCount: filtered.length,
    loading,
    listScrollRef,
  });
  const { handleListScroll, dragProps } = usePanelScroll({
    panel,
    open,
    hideSearch,
    filtered,
    listScrollRef,
    searchInputRef,
    growToward,
    onLoadMore,
    hasMore,
    loading,
  });
  return { panel, listScrollRef, searchInputRef, handleListScroll, dragProps, growToward };
};

export type ComboboxPanel = ReturnType<typeof useComboboxPanel>;

// ── Highlight ─────────────────────────────────────────────────

interface ActiveRowInput {
  model: ComboboxModel;
  keyboard: ListKeyboard;
  panel: ComboboxPanel;
  listItemsRef: { current: (HTMLElement | null)[] };
  multiValueDep: unknown;
}

/** Brings the highlighted row into view, growing the panel when the scroll runs out of room. */
const useActiveRowVisible = ({ activeIndex, listItemsRef, panel, multiValueDep }: ActiveVisibleInput) => {
  const { listScrollRef, growToward } = panel;
  // The first scroll after a filter reset is the list re-homing, not the user moving the highlight.
  const justResetRef = useRef(false);
  const markReset = useCallback(() => {
    justResetRef.current = true;
  }, []);

  // Scroll to keep active item in view. Defer to next frame to avoid racing with
  // focus/scroll from useListNavigation and to run after list reorder on selection.
  useEffect(() => {
    if (activeIndex == null || !listScrollRef.current) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the effect returns a cleanup on other paths; a bare return trips consistent-return
      return undefined;
    }
    const rafId = requestAnimationFrame(() => {
      const item = listItemsRef.current[activeIndex];
      const container = listScrollRef.current;
      if (!item || !container) {
        return;
      }
      const adjustment = scrollAdjustment(
        container.getBoundingClientRect(),
        item.getBoundingClientRect(),
        SCROLL_ARROW_BUFFER,
      );
      if (adjustment) {
        container.scrollTop += adjustment.delta;
        if (!justResetRef.current) {
          growToward(adjustment.direction);
        }
      }
      justResetRef.current = false;
    });
    return () => {
      cancelAnimationFrame(rafId);
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- multiValueDep is a trigger: multi-select reorders the list on selection, so the scroll sync re-runs
  }, [activeIndex, multiValueDep, listItemsRef, listScrollRef, growToward]);

  return markReset;
};

interface ActiveVisibleInput {
  activeIndex: number | null;
  listItemsRef: { current: (HTMLElement | null)[] };
  panel: ComboboxPanel;
  multiValueDep: unknown;
}

/** The highlighted row: follows the pointer in pointer mode, re-homes on open and on every new query. */
export const useActiveRow = ({ model, keyboard, panel, listItemsRef, multiValueDep }: ActiveRowInput) => {
  const { open, filter, navigableOptions, showCreateOption } = model;
  const { setKeyboardNav, forgetPointer, readPointer, trackPointer, isKeyboardNav, notePointerMove } = keyboard;
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const rowCount = navigableOptions.length + (showCreateOption ? 1 : 0);
  const live = useLatest({ activeIndex, rowCount });
  const markReset = useActiveRowVisible({ activeIndex, listItemsRef, panel, multiValueDep });

  useEffect(() => {
    if (open) {
      markReset();
      // oxlint-disable-next-line react/set-state-in-effect, react-doctor/no-adjust-state-on-prop-change -- open/close resets the transient panel state (highlight, filter, keyboard ring) in lock-step with `open`, which may be parent-controlled
      setActiveIndex(0);
    } else {
      // oxlint-disable-next-line react-doctor/no-adjust-state-on-prop-change -- open/close resets the transient panel state (highlight, filter, keyboard ring) in lock-step with `open`, which may be parent-controlled
      setActiveIndex(null);
      forgetPointer();
      setKeyboardNav(false);
    }
  }, [open, markReset, forgetPointer, setKeyboardNav]);

  // Highlight the row under the pointer (or keep the current one when the pointer is off the rows).
  const syncActiveFromElement = useCallback(
    (element: Element | null) => {
      const { activeIndex: current, rowCount: count } = live.current;
      const next = hoveredRowIndex(element, count) ?? current;
      if (next !== current) {
        setActiveIndex(next);
      }
    },
    [live],
  );

  // Track the pointer while open. elementFromPoint is the source for hover — mouseenter
  // lags behind React's async updates. Only sync when the cursor is over OUR panel, and
  // synchronously (no rAF) so our update wins over any other handler.
  const { refs: panelRefs } = panel.panel;
  useEffect(() => {
    if (!open) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the effect returns a cleanup on other paths; a bare return trips consistent-return
      return undefined;
    }
    const onMove = (e: globalThis.MouseEvent) => {
      trackPointer(e.clientX, e.clientY);
      if (isKeyboardNav()) {
        return;
      }
      const element = elementWithin(panelRefs.floating.current, e.clientX, e.clientY);
      if (element) {
        syncActiveFromElement(element);
      }
    };
    document.addEventListener('mousemove', onMove);
    return () => {
      document.removeEventListener('mousemove', onMove);
    };
  }, [open, panelRefs, trackPointer, isKeyboardNav, syncActiveFromElement]);

  // When filter/list changes: truncate refs, sync activeIndex with cursor.
  // Typing is keyboard-origin — do not drop the list ring on filter.
  // After filter, the list remounts (Fragment key=filter) so mouseenter often doesn't fire for
  // elements that appear under a stationary cursor. Use elementFromPoint to set the correct index.
  useLayoutEffect(() => {
    listItemsRef.current.length = rowCount;
    markReset();
    const pointer = readPointer();
    // oxlint-disable-next-line react/set-state-in-effect -- the highlight must re-sync to the cursor right after the list remounts, before paint
    setActiveIndex(pointer ? hoveredRowIndex(document.elementFromPoint(pointer.x, pointer.y), rowCount) : 0);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- filter is the trigger: the list remounts per query and the highlight re-syncs to the cursor
  }, [filter, rowCount, listItemsRef, markReset, readPointer]);

  const handleListMouseMove = useCallback(
    (e: MouseEvent) => {
      trackPointer(e.clientX, e.clientY);
      // Sync from the element under the cursor: the list's own mousemove fires in the right context (works in iframes).
      if (!isKeyboardNav()) {
        syncActiveFromElement(document.elementFromPoint(e.clientX, e.clientY));
      }
      notePointerMove(e.clientX, e.clientY);
    },
    [trackPointer, isKeyboardNav, syncActiveFromElement, notePointerMove],
  );

  return { activeIndex, setActiveIndex, rowCount, handleListMouseMove };
};

export type ActiveRow = ReturnType<typeof useActiveRow>;

// ── Selection and keys ────────────────────────────────────────

interface SelectionInput {
  model: ComboboxModel;
  props: FloatingComboboxCoreProps;
}

/** Picking rows: multi-select range/toggle, single-select close, and remembering whether anything was picked this open. */
export const useComboboxSelection = ({ model, props }: SelectionInput) => {
  const { value, onValueChange, multiple } = props;
  const { open, setOpen, navigableOptions } = model;
  const lastSelectedIndexRef = useRef<number | null>(null);
  const hasSelectedSinceOpenRef = useRef(false);

  useEffect(() => {
    if (open) {
      hasSelectedSinceOpenRef.current = false;
    }
  }, [open]);

  const handleSelect = useCallback(
    (option: ComboboxOption, index: number, event?: MouseEvent) => {
      hasSelectedSinceOpenRef.current = true;
      if (!multiple) {
        onValueChange?.(option.value);
        setOpen(false);
        return;
      }
      const { next, anchor } = toggleMultiValue({
        current: toValueArray(value),
        rows: navigableOptions,
        index,
        optionValue: option.value,
        anchor: lastSelectedIndexRef.current,
        shiftKey: event?.shiftKey === true,
      });
      onValueChange?.(next);
      lastSelectedIndexRef.current = anchor;
    },
    [onValueChange, multiple, value, navigableOptions, setOpen],
  );

  const hasSelectedSinceOpen = useCallback(() => hasSelectedSinceOpenRef.current, []);
  return { handleSelect, hasSelectedSinceOpen };
};

export type ComboboxSelection = ReturnType<typeof useComboboxSelection>;

interface KeysInput {
  model: ComboboxModel;
  panel: ComboboxPanel;
  active: ActiveRow;
  keyboard: ListKeyboard;
  selection: ComboboxSelection;
  multiple?: boolean;
}

/** Keyboard commands: Enter/Space commit, arrows/j/k/Home/End move the highlight, Escape closes. */
export const useComboboxKeys = ({ model, panel, active, keyboard, selection, multiple }: KeysInput) => {
  const { setOpen, handleCreate, navigableOptions, showCreateOption, filter } = model;
  const { activeIndex, setActiveIndex, rowCount } = active;
  const { handleSelect, hasSelectedSinceOpen } = selection;
  const { markKeyboardNav, markKeyboardStep } = keyboard;
  const live = useLatest({
    activeIndex,
    navigableOptions,
    showCreateOption,
    multiple,
    rowCount,
    filter,
    handleSelect,
    handleCreate,
  });

  const commitActive = useCallback(
    (key: string) => {
      const now = live.current;
      const decision = commitDecision({
        key,
        activeIndex: now.activeIndex,
        optionCount: now.navigableOptions.length,
        showCreateOption: now.showCreateOption,
        multiple: now.multiple,
        hasSelectedSinceOpen: hasSelectedSinceOpen(),
      });
      if (decision.type === 'create') {
        now.handleCreate();
        return;
      }
      if (decision.type === 'select') {
        now.handleSelect(now.navigableOptions[decision.index], decision.index);
      }
      if (decision.type === 'close' || decision.close) {
        setOpen(false);
      }
    },
    [live, hasSelectedSinceOpen, setOpen],
  );

  const stepHighlight = useCallback(
    (isDown: boolean) => {
      markKeyboardStep();
      setActiveIndex((prev) => stepActiveIndex(prev, isDown, live.current.rowCount));
    },
    [markKeyboardStep, setActiveIndex, live],
  );

  const handleItemKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const action = vimKeyAction(e.key);
      if (action === undefined) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      stepHighlight(action === 'down');
    },
    [stepHighlight],
  );

  const handleSearchKeyDown = useCallback(
    (event: KeyboardEvent) => {
      const action = navKeyAction(event.key);
      if (action === 'down' || action === 'up') {
        event.preventDefault();
        stepHighlight(action === 'down');
      } else if (action === 'home' || action === 'end') {
        event.preventDefault();
        markKeyboardNav();
        setActiveIndex(edgeIndex(action, live.current.rowCount));
      } else if (isCommitKey(event.key)) {
        // Space picks only from an empty search; after text it is part of
        // the query (and of a value being created), as it is in the sheet.
        if (event.key === ' ' && live.current.filter.trim()) {
          return;
        }
        event.preventDefault();
        commitActive(event.key);
      } else if (event.key === 'Escape') {
        // Consume the dismissal intent so an enclosing sheet (window-level
        // Escape listener) does not also close on the same keypress.
        event.preventDefault();
        setOpen(false);
      }
    },
    [stepHighlight, markKeyboardNav, setActiveIndex, live, commitActive, setOpen],
  );

  // Document-level Enter/Escape to close (catches keys when focus is on the list, not just the search box).
  const { refs: panelRefs, triggerRef: panelTriggerRef } = panel.panel;
  useEffect(() => {
    if (!model.open) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the effect returns a cleanup on other paths; a bare return trips consistent-return
      return undefined;
    }
    const inPanel = (e: globalThis.KeyboardEvent) => {
      const target = isNode(e.target) ? e.target : null;
      return (
        target !== null &&
        (panelRefs.floating.current?.contains(target) === true || panelTriggerRef.current?.contains(target) === true)
      );
    };
    return listenForPanelKeys(inPanel, {
      stopEscape: true,
      onEscape: () => {
        setOpen(false);
      },
      onCommit: commitActive,
    });
  }, [model.open, panelRefs, panelTriggerRef, setOpen, commitActive]);

  return { commitActive, handleItemKeyDown, handleSearchKeyDown };
};

export type ComboboxKeys = ReturnType<typeof useComboboxKeys>;

// ── Aggregate ─────────────────────────────────────────────────

/** Everything the floating combobox's views read, composed from the focused hooks above. */
export const useFloatingCombobox = (props: FloatingComboboxCoreProps) => {
  const { onBlur, disabled, popoverWidth, multiple, hideSearch, onLoadMore, hasMore, loading } = props;
  const model = useComboboxModel(props);
  const keyboard = useListKeyboard();
  const listItemsRef = useRef<(HTMLElement | null)[]>([]);
  const panel = useComboboxPanel({
    model,
    onBlur,
    disabled,
    popoverWidth,
    multiple,
    hideSearch,
    onLoadMore,
    hasMore,
    loading,
  });
  // Multi-select reorders the list on selection, so a value change re-runs the scroll sync.
  const active = useActiveRow({
    model,
    keyboard,
    panel,
    listItemsRef,
    multiValueDep: multiple ? props.value : undefined,
  });
  const selection = useComboboxSelection({ model, props });
  const keys = useComboboxKeys({ model, panel, active, keyboard, selection, multiple });
  const { markKeyboardStep } = keyboard;
  const { setActiveIndex } = active;
  const interactions = useListboxInteractions(panel.panel.context, {
    listRef: listItemsRef,
    activeIndex: active.activeIndex,
    onNavigate: (index) => {
      if (index !== null) {
        markKeyboardStep();
        setActiveIndex(index);
      }
    },
    virtual: true,
    loop: true,
  });
  return { model, keyboard, listItemsRef, panel, active, selection, keys, interactions };
};

export type FloatingCombobox = ReturnType<typeof useFloatingCombobox>;
