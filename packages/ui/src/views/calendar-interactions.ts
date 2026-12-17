import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { GestureResponderEvent } from 'react-native';
import { isWeb } from 'tamagui';

import type { CalendarRange } from './calendar-math';
import { useNativeDrag } from './calendar-native-drag';
import { useCreateSession, useMoveSession, useResizeSession } from './calendar-sessions';
import type { SessionBase } from './calendar-sessions';
import { computeEventMoveRange, dayKeyToDate, isSameDay } from './calendar-shared';
import type {
  CalendarEvent,
  CalendarEventDraft,
  CalendarEventMoveRange,
  DayRangeState,
  DragGhostState,
  EventDragProps,
  MeasurableDayNode,
  ResizePreviewState,
  SettleGhostState,
  SlotTargetState,
} from './calendar-shared';

export interface CalendarInteractionOptions {
  enableEventDrag: boolean | undefined;
  onEventMove: ((event: CalendarEvent, range: CalendarEventMoveRange) => void) | undefined;
  onEventResize: ((event: CalendarEvent, range: CalendarEventMoveRange) => void) | undefined;
  onEventCreate: ((draft: CalendarEventDraft) => void) | undefined;
  onEventClick: ((event: CalendarEvent) => void) | undefined;
  onDateSelect: ((date: Date) => void) | undefined;
  slotMinutes: number;
  hourHeight: number;
  hasTransition: boolean;
  /** Translator for the default new-event title. */
  t: (text: string) => string;
}

/** The drag-to-create editor: one open range plus the title being typed. */
const useCalendarEditor = (
  onEventCreate: CalendarInteractionOptions['onEventCreate'],
  t: CalendarInteractionOptions['t'],
  setCreateDraft: (draft: DayRangeState | null) => void,
) => {
  const [editorState, setEditorState] = useState<DayRangeState | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const editorStateRef = useRef<DayRangeState | null>(null);
  const draftTitleRef = useRef('');
  // oxlint-disable react/refs -- latest-value refs: window-level session handlers must see the committed state in the same render pass, never one commit behind
  editorStateRef.current = editorState;
  draftTitleRef.current = draftTitle;
  // oxlint-enable react/refs

  const openEditor = useCallback(
    (dayKey: string, range: CalendarRange) => {
      setCreateDraft(null);
      setDraftTitle('');
      setEditorState({ dayKey, start: range.start, end: range.end });
    },
    [setCreateDraft],
  );

  const commitEditor = useCallback(() => {
    const state = editorStateRef.current;
    if (!state) {
      return;
    }
    setEditorState(null);
    setCreateDraft(null);
    setDraftTitle('');
    onEventCreate?.({
      title: draftTitleRef.current.trim() || t('New event'),
      start: state.start,
      end: state.end,
    });
  }, [onEventCreate, t, setCreateDraft]);

  return { editorState, editorStateRef, draftTitle, setDraftTitle, openEditor, commitEditor };
};

/** Gesture state the views render: ghosts, targets, previews, drafts and the scroll lock. */
const useGestureState = () => {
  const [dragGhost, setDragGhost] = useState<DragGhostState | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const [slotTarget, setSlotTarget] = useState<SlotTargetState | null>(null);
  const [settle, setSettle] = useState<SettleGhostState | null>(null);
  const [resizePreview, setResizePreview] = useState<ResizePreviewState | null>(null);
  const [createDraft, setCreateDraft] = useState<DayRangeState | null>(null);
  const [scrollLocked, setScrollLocked] = useState(false);
  const [draggingEventId, setDraggingEventId] = useState<string | null>(null);
  const resizePreviewRef = useRef<ResizePreviewState | null>(null);
  // oxlint-disable-next-line react/refs -- latest-value ref: window-level session handlers must see the committed preview in the same render pass, never one commit behind
  resizePreviewRef.current = resizePreview;
  const clearSettle = useCallback(() => {
    setSettle(null);
  }, []);

  return {
    dragGhost,
    setDragGhost,
    dropTargetKey,
    setDropTargetKey,
    slotTarget,
    setSlotTarget,
    settle,
    setSettle,
    clearSettle,
    resizePreview,
    setResizePreview,
    resizePreviewRef,
    createDraft,
    setCreateDraft,
    scrollLocked,
    setScrollLocked,
    draggingEventId,
    setDraggingEventId,
  };
};

/** Day cells and the container register their nodes so native hit-testing can measure them. */
const useDayMeasure = () => {
  const dayRefs = useRef(new Map<string, MeasurableDayNode>());
  const containerNodeRef = useRef<MeasurableDayNode | null>(null);
  const containerOffsetRef = useRef({ x: 0, y: 0 });

  const registerDayRef = useCallback((key: string, node: MeasurableDayNode | null) => {
    if (node) {
      dayRefs.current.set(key, node);
    } else {
      dayRefs.current.delete(key);
    }
  }, []);

  const refreshContainerOffset = useCallback(() => {
    containerNodeRef.current?.measureInWindow?.((x, y) => {
      containerOffsetRef.current = { x, y };
    });
  }, []);

  return { dayRefs, containerNodeRef, containerOffsetRef, registerDayRef, refreshContainerOffset };
};

/** What every session shares: the running session's cleanup, click suppression and the scroll lock. */
const useSessionBase = (setScrollLocked: SessionBase['setScrollLocked']) => {
  // Set after a drag ends so the trailing click doesn't fire onEventClick/onDateSelect.
  const suppressClickRef = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupRef.current?.(), []);

  const suppressNextClick = useCallback(() => {
    suppressClickRef.current = true;
    setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
  }, []);

  return useMemo<SessionBase>(
    () => ({ cleanupRef, suppressClickRef, suppressNextClick, setScrollLocked }),
    [suppressNextClick, setScrollLocked],
  );
};

/** Dropping an event on a different day reports the move; a transition-capable web host also tweens it home. */
const useMoveCommit = (
  onEventMove: CalendarInteractionOptions['onEventMove'],
  settleEnabled: boolean,
  setSettle: (settle: SettleGhostState | null) => void,
) => {
  const beginSettle = useCallback(
    (event: CalendarEvent, from: { x: number; y: number }, to: { x: number; y: number }) => {
      if (settleEnabled) {
        setSettle({ key: Date.now(), title: event.title, color: event.color, from, to });
      }
    },
    [settleEnabled, setSettle],
  );

  const commitMoveToKey = useCallback(
    (event: CalendarEvent, key: string | null) => {
      if (key === null || key === '') {
        return;
      }
      const targetDay = dayKeyToDate(key);
      if (!isSameDay(targetDay, event.start)) {
        onEventMove?.(event, computeEventMoveRange(event, targetDay));
      }
    },
    [onEventMove],
  );

  return { beginSettle, commitMoveToKey };
};

/** The props that make an event chip draggable: pointer on web, responder on native, nothing otherwise. */
const useEventDragProps = (
  flags: { webDragEnabled: boolean; nativeDragEnabled: boolean },
  handleEventPointerDown: (event: CalendarEvent, e: ReactPointerEvent<HTMLElement>, mode: 'day' | 'slot') => void,
  native: ReturnType<typeof useNativeDrag>,
) => {
  const { webDragEnabled, nativeDragEnabled } = flags;
  return useCallback(
    (event: CalendarEvent, mode: 'day' | 'slot' = 'day'): EventDragProps => {
      const props: EventDragProps = { 'data-calendar-event': event.id };
      if (webDragEnabled) {
        return {
          ...props,
          onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
            handleEventPointerDown(event, e, mode);
          },
        };
      }
      if (nativeDragEnabled) {
        return {
          ...props,
          // Claim the touch so moves continue outside the chip (ScrollView-safe once dragging).
          onStartShouldSetResponder: () => true,
          onMoveShouldSetResponder: () => true,
          onResponderTerminationRequest: () => !native.isDragging(),
          onResponderGrant: (e: GestureResponderEvent) => {
            native.grant(event, e);
          },
          onResponderMove: native.move,
          onResponderRelease: native.release,
          onResponderTerminate: native.terminate,
        };
      }
      return props;
    },
    [webDragEnabled, nativeDragEnabled, handleEventPointerDown, native],
  );
};

/** Which gesture surfaces are live: web pointer sessions need a DOM, native responders need a non-web host. */
const gestureFlags = ({ enableEventDrag, onEventMove, onEventResize, onEventCreate }: CalendarInteractionOptions) => {
  const dragEnabled = enableEventDrag ?? onEventMove !== undefined;
  // Web still needs a DOM for hit-testing / window listeners.
  const hasDom = isWeb && typeof window !== 'undefined' && typeof document !== 'undefined';
  return {
    dragEnabled,
    hasDom,
    webDragEnabled: dragEnabled && hasDom,
    nativeDragEnabled: dragEnabled && !isWeb,
    webResizeEnabled: onEventResize !== undefined && hasDom,
    createEnabled: onEventCreate !== undefined && hasDom,
  };
};

/**
 * Calendar drag / resize / create sessions (web pointer + native responder),
 * the drag-to-create editor state and the FLIP settle ghost. Owns every piece
 * of gesture state so the view only renders it.
 */
export const useCalendarInteractions = (options: CalendarInteractionOptions) => {
  const { onEventMove, onEventResize, onEventCreate, onEventClick, onDateSelect } = options;
  const { slotMinutes, hourHeight, hasTransition, t } = options;
  const flags = gestureFlags(options);
  const { hasDom, webDragEnabled, nativeDragEnabled, webResizeEnabled, createEnabled } = flags;

  const state = useGestureState();
  const { setSettle, setDragGhost, setDropTargetKey, setSlotTarget, setDraggingEventId, setCreateDraft } = state;
  const editor = useCalendarEditor(onEventCreate, t, setCreateDraft);
  const measure = useDayMeasure();
  const base = useSessionBase(state.setScrollLocked);
  const { beginSettle, commitMoveToKey } = useMoveCommit(onEventMove, hasTransition && hasDom, setSettle);

  const handleEventPointerDown = useMoveSession({
    base,
    enabled: webDragEnabled,
    slotMinutes,
    hourHeight,
    onEventMove,
    commitMoveToKey,
    beginSettle,
    setDragGhost,
    setDropTargetKey,
    setSlotTarget,
    setDraggingEventId,
  });

  const handleResizePointerDown = useResizeSession({
    base,
    enabled: webResizeEnabled,
    hourHeight,
    slotMinutes,
    onEventResize,
    resizePreviewRef: state.resizePreviewRef,
    setResizePreview: state.setResizePreview,
  });

  const handleGridPointerDown = useCreateSession({
    base,
    hasDom,
    createEnabled,
    hourHeight,
    slotMinutes,
    onDateSelect,
    editorOpenRef: editor.editorStateRef,
    openEditor: editor.openEditor,
    setCreateDraft,
  });

  const native = useNativeDrag({
    enabled: nativeDragEnabled,
    dayRefs: measure.dayRefs,
    containerOffsetRef: measure.containerOffsetRef,
    refreshContainerOffset: measure.refreshContainerOffset,
    suppressNextClick: base.suppressNextClick,
    commitMoveToKey,
    onEventClick,
    setScrollLocked: state.setScrollLocked,
    setDragGhost,
    setDropTargetKey,
    setDraggingEventId,
  });

  const getEventDragProps = useEventDragProps(flags, handleEventPointerDown, native);

  return {
    ...flags,
    ...state,
    ...editor,
    containerNodeRef: measure.containerNodeRef,
    registerDayRef: measure.registerDayRef,
    refreshContainerOffset: measure.refreshContainerOffset,
    suppressClickRef: base.suppressClickRef,
    handleResizePointerDown,
    handleGridPointerDown,
    getEventDragProps,
  };
};
