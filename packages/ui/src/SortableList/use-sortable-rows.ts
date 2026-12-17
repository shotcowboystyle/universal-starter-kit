import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode, RefObject } from 'react';

import {
  AUTO_SCROLL_EDGE_PX,
  AUTO_SCROLL_MAX_SPEED,
  LIST_COLUMN_ID,
  TOUCH_LONG_PRESS_MS,
  applyReorder,
  autoScrollVelocity,
  describeCancel,
  describeDragState,
  formatListAnnouncement,
  insertionIndexForY,
  keyboardLift,
  keyboardMove,
  listBoardSnapshot,
  resolveDrop,
  siblingOffset,
} from '../views/kanban-dnd';
import type { KanbanKeyboardDrag } from '../views/kanban-dnd';

import { isActivationKey, sessionKeyAction, shouldLiftOnKey, sortableHandleId } from './sortable-keys';
import type { SessionKeyAction } from './sortable-keys';

type AnnounceType = Parameters<typeof describeDragState>[0] | 'cancel';

export type SortableMode = 'keyboard' | 'pointer';

export interface SortableSession {
  mode: SortableMode;
  sourceIndex: number;
  targetIndex: number;
  id: string;
  label: string;
  size: number;
}

export interface UseSortableRowsOptions<T> {
  items: T[];
  getId: (item: T, index: number) => string;
  getLabel: (item: T, index: number) => string;
  canReorder?: (item: T, index: number) => boolean;
  onChange?: (next: T[]) => void;
  enabled: boolean;
  containerRef: RefObject<HTMLElement | null>;
  rowSelector?: string;
}

const noopCleanup = (): void => {
  // Nothing was subscribed, so there is nothing to undo.
};

const DEFAULT_ROW_SELECTOR = '[data-sortable-row], [data-child-row]';

const SortableSessionContext = createContext<{ sourceId: string | null }>({
  sourceId: null,
});

/** Lets a remount-prone cell (ChildTable handle) read lift state without recreating column defs. */
// oxlint-disable-next-line sonarjs/function-name -- exported React provider component; PascalCase is the public name consumers import
export const SortableSessionProvider = ({ sourceId, children }: { sourceId: string | null; children: ReactNode }) =>
  createElement(SortableSessionContext.Provider, { value: { sourceId } }, children);

export const useSortableDragging = (itemId: string) => {
  const { sourceId } = useContext(SortableSessionContext);
  return sourceId === itemId;
};

interface RowKeyEvent {
  key: string;
  preventDefault: () => void;
}
interface PointerDownEvent {
  pointerType?: string;
  clientY: number;
  pointerId?: number;
  preventDefault?: () => void;
}
interface MeasuredRows {
  items: { index: number; start: number; size: number }[];
  size: number;
}

const DEFAULT_ROW_SIZE = 44;

/** Stable ids / labels and the list snapshot the kanban DnD helpers read. */
const useSortableIds = <T>(
  items: T[],
  getId: (item: T, index: number) => string,
  getLabel: (item: T, index: number) => string,
) => {
  const board = useMemo(() => listBoardSnapshot(items.length), [items.length]);
  const ids = useMemo(() => items.map((item, i) => getId(item, i)), [items, getId]);
  const labels = useMemo(() => items.map((item, i) => getLabel(item, i)), [items, getLabel]);
  return { board, ids, labels };
};

/** Lift-session state: the React state, a ref mirror for event handlers, and the live-region text. */
const useSessionState = <T>(items: T[]) => {
  const [session, setSession] = useState<SortableSession | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const sessionRef = useRef<SortableSession | null>(null);
  const itemsRef = useRef(items);
  useLayoutEffect(() => {
    sessionRef.current = session;
    itemsRef.current = items;
  });

  /** Sets (or clears) the session in state and in the ref handlers read synchronously. */
  const commitSession = useCallback((next: SortableSession | null) => {
    setSession(next);
    sessionRef.current = next;
  }, []);

  return { session, announcement, setAnnouncement, sessionRef, itemsRef, commitSession };
};

interface SessionActionsArgs<T> {
  options: UseSortableRowsOptions<T>;
  board: ReturnType<typeof listBoardSnapshot>;
  ids: string[];
  labels: string[];
  state: ReturnType<typeof useSessionState<T>>;
}

/** Lift / move / drop / cancel, each announced to the live region. */
const useSessionActions = <T>({ options, board, ids, labels, state }: SessionActionsArgs<T>) => {
  const { items, canReorder, onChange, enabled, containerRef } = options;
  const { setAnnouncement, sessionRef, itemsRef, commitSession } = state;

  const rowEnabled = useCallback(
    (index: number) => {
      if (!enabled || index < 0 || index >= items.length) {
        return false;
      }
      return canReorder ? canReorder(items[index], index) : true;
    },
    [canReorder, enabled, items],
  );

  const announce = useCallback(
    (type: AnnounceType, drag: KanbanKeyboardDrag, label: string) => {
      const text =
        type === 'cancel'
          ? formatListAnnouncement(describeCancel(drag, board, label), { sourcePosition: drag.sourceIndex + 1 })
          : formatListAnnouncement(describeDragState(type, drag, board, label));
      setAnnouncement(text);
    },
    [board, setAnnouncement],
  );

  const toDrag = useCallback(
    (s: SortableSession): KanbanKeyboardDrag => ({
      sourceColumnId: LIST_COLUMN_ID,
      sourceIndex: s.sourceIndex,
      target: { columnId: LIST_COLUMN_ID, index: s.targetIndex },
    }),
    [],
  );

  const focusRow = useCallback(
    (id: string) => {
      const el = containerRef.current?.querySelector(`[data-sortable-row="${id}"], [data-child-row-id="${id}"]`);
      if (el instanceof HTMLElement) {
        el.focus();
      }
    },
    [containerRef],
  );

  const liftAt = useCallback(
    (index: number, mode: SortableMode) => {
      const kb = rowEnabled(index) ? keyboardLift(board, LIST_COLUMN_ID, index) : null;
      if (!kb) {
        return false;
      }
      const next: SortableSession = {
        mode,
        sourceIndex: index,
        targetIndex: kb.target.index,
        id: ids[index],
        label: labels[index],
        size: DEFAULT_ROW_SIZE,
      };
      commitSession(next);
      announce('lift', kb, next.label);
      return true;
    },
    [announce, board, ids, labels, rowEnabled, commitSession],
  );

  const moveSession = useCallback(
    (direction: 'up' | 'down') => {
      const { current } = sessionRef;
      if (!current) {
        return false;
      }
      const drag = toDrag(current);
      const moved = keyboardMove(drag, board, direction);
      if (moved === drag) {
        return true;
      }
      commitSession({ ...current, targetIndex: moved.target.index });
      announce('move', moved, current.label);
      return true;
    },
    [announce, board, toDrag, sessionRef, commitSession],
  );

  const dropSession = useCallback(() => {
    const { current } = sessionRef;
    if (!current) {
      return false;
    }
    const drag = toDrag(current);
    const result = resolveDrop(drag);
    announce('drop', drag, current.label);
    commitSession(null);
    if (result.commit) {
      onChange?.(applyReorder(itemsRef.current, result.from.index, result.to.index));
    }
    requestAnimationFrame(() => {
      focusRow(current.id);
    });
    return true;
  }, [announce, focusRow, onChange, toDrag, sessionRef, itemsRef, commitSession]);

  const cancelSession = useCallback(() => {
    const { current } = sessionRef;
    if (!current) {
      return false;
    }
    announce('cancel', toDrag(current), current.label);
    commitSession(null);
    requestAnimationFrame(() => {
      focusRow(current.id);
    });
    return true;
  }, [announce, focusRow, toDrag, sessionRef, commitSession]);

  return { rowEnabled, announce, toDrag, liftAt, moveSession, dropSession, cancelSession };
};

type SessionActions = ReturnType<typeof useSessionActions>;

/** Row / handle key handlers plus the window-level key layer that drives an active session. */
const useSortableKeyboard = ({
  enabled,
  ids,
  sessionRef,
  actions,
}: {
  enabled: boolean;
  ids: string[];
  sessionRef: RefObject<SortableSession | null>;
  actions: SessionActions;
}) => {
  const { liftAt, moveSession, dropSession, cancelSession } = actions;

  const onRowKeyDown = (index: number, e: RowKeyEvent) => {
    if (shouldLiftOnKey(enabled, sessionRef.current !== null, e.key, [' '])) {
      e.preventDefault();
      liftAt(index, 'keyboard');
    }
  };

  const onHandleKeyDown = (index: number, e: RowKeyEvent) => {
    if (shouldLiftOnKey(enabled, sessionRef.current !== null, e.key, [' ', 'Enter'])) {
      e.preventDefault();
      liftAt(index, 'keyboard');
    }
  };

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      return noopCleanup;
    }
    const runners: Record<SessionKeyAction, () => boolean> = {
      cancel: cancelSession,
      down: () => moveSession('down'),
      up: () => moveSession('up'),
      drop: dropSession,
    };
    const onSessionKey = (e: KeyboardEvent) => {
      const action = sessionKeyAction(e.key);
      if (action) {
        e.preventDefault();
        e.stopPropagation();
        runners[action]();
      }
    };
    const onIdleKey = (e: KeyboardEvent) => {
      const handleId = isActivationKey(e.key) ? sortableHandleId(e.target) : null;
      const index = handleId === null ? -1 : ids.indexOf(handleId);
      if (index !== -1) {
        e.preventDefault();
        liftAt(index, 'keyboard');
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (sessionRef.current) {
        onSessionKey(e);
      } else {
        onIdleKey(e);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [cancelSession, dropSession, enabled, ids, liftAt, moveSession, sessionRef]);

  return { onRowKeyDown, onHandleKeyDown };
};

/** Row rects relative to the container's scroll origin. */
const measureRows = (root: HTMLElement | null, rowSelector: string): MeasuredRows => {
  if (!root) {
    return { items: [], size: DEFAULT_ROW_SIZE };
  }
  const { top } = root.getBoundingClientRect();
  const rows = [...root.querySelectorAll(rowSelector)].map((el, index) => {
    const r = el.getBoundingClientRect();
    return { index, start: r.top - top + root.scrollTop, size: r.height };
  });
  return { items: rows, size: rows[0]?.size ?? DEFAULT_ROW_SIZE };
};

/** Pointer-space Y inside the container's scrolled content. */
const localYIn = (root: HTMLElement | null, clientY: number): number =>
  root ? clientY - root.getBoundingClientRect().top + root.scrollTop : 0;

/** Scrolls the container while the pointer rides its top/bottom edge. */
const autoScrollContainer = (root: HTMLElement, clientY: number) => {
  const rect = root.getBoundingClientRect();
  const vel = autoScrollVelocity({
    pos: clientY,
    start: rect.top,
    end: rect.bottom,
    edge: AUTO_SCROLL_EDGE_PX,
    maxSpeed: AUTO_SCROLL_MAX_SPEED,
  });
  if (vel) {
    root.scrollTop += vel;
  }
};

interface PointerDragHandlers {
  pointerType: string | undefined;
  lift: () => void;
  track: (ev: PointerEvent) => void;
  drop: () => boolean;
  cancel: () => boolean;
}

/** Wires one pointer gesture: lifts at once for a mouse, after a long-press for touch, until release. */
const trackPointerDrag = ({ pointerType = 'mouse', lift, track, drop, cancel }: PointerDragHandlers) => {
  let lifted = false;
  let hold: ReturnType<typeof setTimeout> | null = null;
  const liftOnce = () => {
    if (!lifted) {
      lifted = true;
      lift();
    }
  };

  const listeners = new AbortController();
  const finish = (end: () => boolean) => {
    if (hold != null) {
      clearTimeout(hold);
    }
    listeners.abort();
    if (lifted) {
      end();
    }
  };

  const { signal } = listeners;
  window.addEventListener(
    'pointermove',
    (ev) => {
      if (lifted) {
        track(ev);
      }
    },
    { signal },
  );
  window.addEventListener(
    'pointerup',
    () => {
      finish(drop);
    },
    { signal },
  );
  window.addEventListener(
    'pointercancel',
    () => {
      finish(cancel);
    },
    { signal },
  );

  if (pointerType === 'mouse') {
    liftOnce();
  } else {
    hold = setTimeout(liftOnce, TOUCH_LONG_PRESS_MS);
  }
};

/** Pointer (mouse / touch long-press) dragging over the same session machinery. */
const useSortablePointer = <T>({
  options,
  enabled,
  state,
  actions,
}: {
  options: UseSortableRowsOptions<T>;
  enabled: boolean;
  state: ReturnType<typeof useSessionState<T>>;
  actions: SessionActions;
}) => {
  const { containerRef, rowSelector = DEFAULT_ROW_SELECTOR } = options;
  const { session, sessionRef, itemsRef, commitSession } = state;
  const { rowEnabled, announce, toDrag, liftAt, dropSession, cancelSession } = actions;

  const measure = useCallback(() => measureRows(containerRef.current, rowSelector), [containerRef, rowSelector]);

  const targetFor = useCallback(
    (clientY: number, sourceIndex: number, { items: measured, size }: MeasuredRows) =>
      insertionIndexForY({
        localY: localYIn(containerRef.current, clientY),
        items: measured,
        sourceIndex,
        count: itemsRef.current.length,
        size,
      }),
    [containerRef, itemsRef],
  );

  /** Moves the drop gap to `target` (announced) when it differs from the session's. */
  const retarget = useCallback(
    (target: number) => {
      const { current } = sessionRef;
      if (!current || target === current.targetIndex) {
        return;
      }
      const moved = { ...current, targetIndex: target };
      commitSession(moved);
      announce('move', toDrag(moved), moved.label);
    },
    [announce, commitSession, sessionRef, toDrag],
  );

  const liftPointer = useCallback(
    (index: number, clientY: number) => {
      const measured = measure();
      if (!liftAt(index, 'pointer')) {
        return;
      }
      const { current } = sessionRef;
      if (current) {
        commitSession({ ...current, size: measured.size });
      }
      retarget(targetFor(clientY, index, measured));
    },
    [commitSession, liftAt, measure, retarget, sessionRef, targetFor],
  );

  const trackPointer = useCallback(
    (ev: PointerEvent) => {
      const root = containerRef.current;
      const { current } = sessionRef;
      if (!root || !current) {
        return;
      }
      autoScrollContainer(root, ev.clientY);
      retarget(targetFor(ev.clientY, current.sourceIndex, measure()));
    },
    [containerRef, measure, retarget, sessionRef, targetFor],
  );

  const onHandlePointerDown = useCallback(
    (index: number, e: PointerDownEvent) => {
      if (enabled && rowEnabled(index)) {
        e.preventDefault?.();
        trackPointerDrag({
          pointerType: e.pointerType,
          lift: () => {
            liftPointer(index, e.clientY);
          },
          track: trackPointer,
          drop: dropSession,
          cancel: cancelSession,
        });
      }
    },
    [cancelSession, dropSession, enabled, liftPointer, rowEnabled, trackPointer],
  );

  const translateForIndex = useCallback(
    (index: number) =>
      session
        ? siblingOffset({
            index,
            sourceIndex: session.sourceIndex,
            gapIndex: session.targetIndex,
            size: session.size,
          })
        : 0,
    [session],
  );

  return { onHandlePointerDown, translateForIndex };
};

export const useSortableRows = <T>(options: UseSortableRowsOptions<T>) => {
  const { items, getId, getLabel, enabled } = options;
  const [focusedIndex, setFocusedIndex] = useState(0);
  const { board, ids, labels } = useSortableIds(items, getId, getLabel);
  const state = useSessionState(items);
  const actions = useSessionActions({ options, board, ids, labels, state });
  const { onRowKeyDown, onHandleKeyDown } = useSortableKeyboard({
    enabled,
    ids,
    sessionRef: state.sessionRef,
    actions,
  });
  const { onHandlePointerDown, translateForIndex } = useSortablePointer({ options, enabled, state, actions });

  return {
    session: state.session,
    announcement: state.announcement,
    focusedIndex,
    setFocusedIndex,
    rowEnabled: actions.rowEnabled,
    ids,
    labels,
    liftAt: actions.liftAt,
    onRowKeyDown,
    onHandleKeyDown,
    onHandlePointerDown,
    translateForIndex,
    liveProps: {
      'aria-live': 'polite' as const,
      'aria-atomic': true,
      'data-sortable-live': 'true',
    },
  };
};
