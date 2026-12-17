import { useCallback } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';

import {
  MINUTES_PER_DAY,
  computeResizeRange,
  createRangeFromDrag,
  minutesToY,
  moveRangeToSlot,
  snapMinutes,
  yToMinutes,
} from './calendar-math';
import type { CalendarRange } from './calendar-math';
import { dateAtMinutes, dayKeyToDate, formatDateKey, isPrimaryButton } from './calendar-shared';
import type {
  CalendarEvent,
  CalendarEventMoveRange,
  DayRangeState,
  DragGhostState,
  PointerLike,
  ResizePreviewState,
  SlotTargetState,
} from './calendar-shared';
import { holdClickSuppressionUntilRelease } from './dom-interop';
import { startWebPointerSession } from './web-pointer-session';

type Setter<T> = Dispatch<SetStateAction<T>>;
interface Point {
  x: number;
  y: number;
}

/** Session bookkeeping every web pointer gesture shares. */
export interface SessionBase {
  /** Tears down the live window-level session; null when none. */
  cleanupRef: RefObject<(() => void) | null>;
  /** True just after a drag so the trailing click is swallowed. */
  suppressClickRef: RefObject<boolean>;
  suppressNextClick: () => void;
  setScrollLocked: Setter<boolean>;
}

/** A press claims the pointer: it must not start a parent session, and it replaces any live one. */
const claimPointer = (e: PointerLike, cleanupRef: SessionBase['cleanupRef']) => {
  e.stopPropagation?.();
  cleanupRef.current?.();
};

const dayKeyAtPoint = (x: number, y: number): string | null =>
  document.elementFromPoint?.(x, y)?.closest<HTMLElement>('[data-calendar-day]')?.dataset.calendarDay ?? null;

const timeColumnAtPoint = (x: number, y: number): HTMLElement | null =>
  document.elementFromPoint?.(x, y)?.closest<HTMLElement>('[data-calendar-timecol]') ?? null;

// ---------------------------------------------------------------------------
// Event move drag (day mode: month cells / all-day strip; slot mode: time-grid columns)
// ---------------------------------------------------------------------------

export interface MoveSessionOptions {
  base: SessionBase;
  enabled: boolean;
  slotMinutes: number;
  hourHeight: number;
  onEventMove: ((event: CalendarEvent, range: CalendarEventMoveRange) => void) | undefined;
  commitMoveToKey: (event: CalendarEvent, key: string | null) => void;
  beginSettle: (event: CalendarEvent, from: Point, to: Point) => void;
  setDragGhost: Setter<DragGhostState | null>;
  setDropTargetKey: Setter<string | null>;
  setSlotTarget: Setter<SlotTargetState | null>;
  setDraggingEventId: Setter<string | null>;
}

export const useMoveSession = ({
  base: { cleanupRef, suppressClickRef, suppressNextClick, setScrollLocked },
  enabled,
  slotMinutes,
  hourHeight,
  onEventMove,
  commitMoveToKey,
  beginSettle,
  setDragGhost,
  setDropTargetKey,
  setSlotTarget,
  setDraggingEventId,
}: MoveSessionOptions) =>
  useCallback(
    (event: CalendarEvent, e: PointerLike, mode: 'day' | 'slot') => {
      if (!enabled || !isPrimaryButton(e)) {
        return;
      }
      // Don't let a chip/block press start the column's drag-to-create session.
      claimPointer(e, cleanupRef);

      const originRect = e.currentTarget?.getBoundingClientRect?.() ?? null;
      const durationMin = event.end
        ? Math.max(slotMinutes, (event.end.getTime() - event.start.getTime()) / 60_000)
        : slotMinutes;
      const grabOffsetMin = mode === 'slot' && originRect ? yToMinutes(e.clientY - originRect.top, hourHeight) : 0;

      const findSlotTarget = (x: number, y: number) => {
        const colEl = timeColumnAtPoint(x, y);
        const dayKey = colEl?.dataset.calendarTimecol;
        if (!colEl || dayKey === undefined || dayKey === '') {
          return null;
        }
        const rect = colEl.getBoundingClientRect();
        const raw = yToMinutes(y - rect.top, hourHeight) - grabOffsetMin;
        const startMin = Math.max(0, Math.min(MINUTES_PER_DAY - durationMin, snapMinutes(raw, slotMinutes, 'round')));
        return { dayKey, startMin, durationMin, rect };
      };

      const endVisuals = () => {
        setDragGhost(null);
        setDropTargetKey(null);
        setSlotTarget(null);
        setDraggingEventId(null);
        setScrollLocked(false);
        cleanupRef.current = null;
      };

      const moveGhost = (pt: Point) => {
        setDragGhost({ event, x: pt.x, y: pt.y });
      };

      /** Slot drop: move to the slot and settle onto it. False when the pointer is not over a time column. */
      const dropOnSlot = (pt: Point, ghostFrom: Point): boolean => {
        const target = findSlotTarget(pt.x, pt.y);
        if (!target) {
          return false;
        }
        const range = moveRangeToSlot(event, dayKeyToDate(target.dayKey), target.startMin);
        if (range.start.getTime() !== event.start.getTime()) {
          onEventMove?.(event, range);
        }
        beginSettle(event, ghostFrom, {
          x: target.rect.left + 2,
          y: target.rect.top + minutesToY(target.startMin, hourHeight),
        });
        return true;
      };

      /** Day drop: move to the day cell and settle onto it. False when the pointer is not over a day. */
      const dropOnDay = (pt: Point, ghostFrom: Point): boolean => {
        const dayKey = dayKeyAtPoint(pt.x, pt.y);
        if (dayKey === null || dayKey === '') {
          return false;
        }
        commitMoveToKey(event, dayKey);
        const rect = document.querySelector(`[data-calendar-day="${dayKey}"]`)?.getBoundingClientRect?.();
        if (rect) {
          beginSettle(event, ghostFrom, { x: rect.left + 4, y: rect.top + 24 });
        }
        return true;
      };

      const settleHome = (from: Point) => {
        if (originRect) {
          beginSettle(event, from, { x: originRect.left, y: originRect.top });
        }
      };

      let lastPoint = { x: e.clientX, y: e.clientY };
      cleanupRef.current = startWebPointerSession({
        pointerType: e.pointerType,
        startX: e.clientX,
        startY: e.clientY,
        onActivate: (pt) => {
          lastPoint = pt;
          setDraggingEventId(event.id);
          setScrollLocked(true);
          moveGhost(pt);
        },
        onMove: (pt) => {
          lastPoint = pt;
          moveGhost(pt);
          if (mode !== 'slot') {
            setDropTargetKey(dayKeyAtPoint(pt.x, pt.y));
            return;
          }
          const target = findSlotTarget(pt.x, pt.y);
          setSlotTarget(target ? { dayKey: target.dayKey, startMin: target.startMin, durationMin } : null);
          setDropTargetKey(target ? null : dayKeyAtPoint(pt.x, pt.y));
        },
        onCommit: (pt) => {
          endVisuals();
          suppressNextClick();
          const ghostFrom = { x: pt.x + 12, y: pt.y + 12 };
          if ((mode === 'slot' && dropOnSlot(pt, ghostFrom)) || dropOnDay(pt, ghostFrom)) {
            return;
          }
          // No target: animate back home (same as cancel).
          settleHome(ghostFrom);
        },
        onCancel: () => {
          const ghost = { x: lastPoint.x + 12, y: lastPoint.y + 12 };
          endVisuals();
          // Escape cancel: pointer is still down — keep suppressing until release.
          holdClickSuppressionUntilRelease(suppressClickRef);
          settleHome(ghost);
        },
        onSettled: (activated) => {
          if (!activated) {
            endVisuals();
          }
        },
      });
    },
    [
      enabled,
      cleanupRef,
      suppressClickRef,
      suppressNextClick,
      setScrollLocked,
      slotMinutes,
      hourHeight,
      onEventMove,
      commitMoveToKey,
      beginSettle,
      setDragGhost,
      setDropTargetKey,
      setSlotTarget,
      setDraggingEventId,
    ],
  );

// ---------------------------------------------------------------------------
// Event resize (time grid; snap jumps tween)
// ---------------------------------------------------------------------------

export interface ResizeSessionOptions {
  base: SessionBase;
  enabled: boolean;
  hourHeight: number;
  slotMinutes: number;
  onEventResize: ((event: CalendarEvent, range: CalendarEventMoveRange) => void) | undefined;
  resizePreviewRef: { readonly current: ResizePreviewState | null };
  setResizePreview: Setter<ResizePreviewState | null>;
}

const resizeChanged = (event: CalendarEvent, preview: ResizePreviewState): boolean => {
  const prevEnd = event.end ?? event.start;
  return preview.start.getTime() !== event.start.getTime() || preview.end.getTime() !== prevEnd.getTime();
};

export const useResizeSession = ({
  base: { cleanupRef, suppressClickRef, suppressNextClick, setScrollLocked },
  enabled,
  hourHeight,
  slotMinutes,
  onEventResize,
  resizePreviewRef,
  setResizePreview,
}: ResizeSessionOptions) =>
  useCallback(
    (event: CalendarEvent, edge: 'start' | 'end', e: PointerLike) => {
      if (!enabled || !isPrimaryButton(e)) {
        return;
      }
      claimPointer(e, cleanupRef);

      const colRect = e.currentTarget?.closest<HTMLElement>('[data-calendar-timecol]')?.getBoundingClientRect?.();
      if (!colRect) {
        return;
      }

      const applyPreview = (pt: Point) => {
        const raw = yToMinutes(pt.y - colRect.top, hourHeight);
        const range = computeResizeRange(event, edge, raw, slotMinutes);
        setResizePreview({ id: event.id, start: range.start, end: range.end });
      };

      const endGesture = () => {
        setResizePreview(null);
        setScrollLocked(false);
        cleanupRef.current = null;
      };

      cleanupRef.current = startWebPointerSession({
        pointerType: e.pointerType,
        startX: e.clientX,
        startY: e.clientY,
        thresholdPx: 1,
        onActivate: (pt) => {
          setScrollLocked(true);
          applyPreview(pt);
        },
        onMove: applyPreview,
        onCommit: () => {
          const preview = resizePreviewRef.current;
          endGesture();
          suppressNextClick();
          if (preview && resizeChanged(event, preview)) {
            onEventResize?.(event, { start: preview.start, end: preview.end });
          }
        },
        onCancel: () => {
          // Preview reverts — the block tweens back to its committed geometry.
          endGesture();
          holdClickSuppressionUntilRelease(suppressClickRef);
        },
        onSettled: (activated) => {
          if (!activated) {
            endGesture();
          }
        },
      });
    },
    [
      enabled,
      cleanupRef,
      suppressClickRef,
      suppressNextClick,
      setScrollLocked,
      hourHeight,
      slotMinutes,
      onEventResize,
      resizePreviewRef,
      setResizePreview,
    ],
  );

// ---------------------------------------------------------------------------
// Drag-to-create on the empty time grid
// ---------------------------------------------------------------------------

export interface CreateSessionOptions {
  base: SessionBase;
  /** True when a DOM exists to host the gesture. */
  hasDom: boolean;
  /** True when `onEventCreate` is wired; otherwise the grid only reports taps. */
  createEnabled: boolean;
  hourHeight: number;
  slotMinutes: number;
  onDateSelect: ((date: Date) => void) | undefined;
  editorOpenRef: { readonly current: DayRangeState | null };
  openEditor: (dayKey: string, range: CalendarRange) => void;
  setCreateDraft: Setter<DayRangeState | null>;
}

export const useCreateSession = ({
  base: { cleanupRef, suppressClickRef, suppressNextClick, setScrollLocked },
  hasDom,
  createEnabled,
  hourHeight,
  slotMinutes,
  onDateSelect,
  editorOpenRef,
  openEditor,
  setCreateDraft,
}: CreateSessionOptions) =>
  useCallback(
    (day: Date, e: PointerLike) => {
      if (!hasDom || !isPrimaryButton(e) || editorOpenRef.current) {
        return;
      }
      cleanupRef.current?.();

      const colRect = e.currentTarget?.getBoundingClientRect?.();
      if (!colRect) {
        return;
      }
      const dayKey = formatDateKey(day);
      const anchorRaw = yToMinutes(e.clientY - colRect.top, hourHeight);
      let created = false;
      // The session closure owns the latest sketched range — state updaters
      // must stay pure, so the commit path never reads it back from state.
      let lastRange: CalendarRange | null = null;

      const sketch = (pt: Point) => {
        const raw = yToMinutes(pt.y - colRect.top, hourHeight);
        const range = createRangeFromDrag(day, anchorRaw, raw, slotMinutes);
        lastRange = range;
        setCreateDraft({ dayKey, start: range.start, end: range.end });
      };

      cleanupRef.current = startWebPointerSession({
        pointerType: e.pointerType,
        startX: e.clientX,
        startY: e.clientY,
        onActivate: (pt) => {
          if (!createEnabled) {
            return;
          }
          created = true;
          setScrollLocked(true);
          sketch(pt);
        },
        onMove: (pt) => {
          if (createEnabled) {
            sketch(pt);
          }
        },
        onCommit: () => {
          setScrollLocked(false);
          cleanupRef.current = null;
          suppressNextClick();
          if (!created) {
            return;
          }
          const range = lastRange ?? createRangeFromDrag(day, anchorRaw, anchorRaw, slotMinutes);
          // Defer past the release's trailing click: the live-commit panel
          // dismisses on outside press, and the drag's own click
          // would otherwise flash-commit the editor before it can be used.
          // The sketch stays mounted until openEditor swaps it in.
          setTimeout(() => {
            openEditor(dayKey, range);
          }, 0);
        },
        onCancel: () => {
          setCreateDraft(null);
          setScrollLocked(false);
          cleanupRef.current = null;
        },
        onTapInstead: () => {
          cleanupRef.current = null;
          if (!suppressClickRef.current) {
            onDateSelect?.(dateAtMinutes(day, snapMinutes(anchorRaw, slotMinutes, 'floor')));
          }
        },
        onSettled: (activated) => {
          if (!activated) {
            cleanupRef.current = null;
          }
        },
      });
    },
    [
      hasDom,
      createEnabled,
      cleanupRef,
      suppressClickRef,
      suppressNextClick,
      setScrollLocked,
      hourHeight,
      slotMinutes,
      onDateSelect,
      editorOpenRef,
      openEditor,
      setCreateDraft,
    ],
  );
