import { renderWithProviders } from '@repo/test-utils';
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Calendar } from './Calendar';
import type { CalendarEvent } from './Calendar';

type CalendarProps = ComponentProps<typeof Calendar>;

const start = new Date(2026, 2, 10, 9, 0);
const events: CalendarEvent[] = [{ id: 'evt-1', title: 'Standup', start, end: new Date(2026, 2, 10, 9, 30) }];

const rectAt = (top: number): DOMRect => ({
  top,
  left: 0,
  right: 100,
  bottom: top + 1000,
  width: 100,
  height: 1000,
  x: 0,
  y: top,
  toJSON: () => ({}),
});

const renderWeek = (props: Partial<CalendarProps> = {}) => {
  const { container } = renderWithProviders(
    <Calendar
      events={events}
      viewType="week"
      initialDate={start}
      height={600}
      {...props}
    />,
  );
  const query = (selector: string): HTMLElement => {
    const node = container.querySelector<HTMLElement>(selector);
    expect(node).toBeTruthy();
    return node!;
  };
  return { container, query };
};

describe('Calendar time-grid gestures', () => {
  // oxlint-disable-next-line typescript/unbound-method -- saved only to be reassigned on teardown; happy-dom may not define elementFromPoint, which vi.spyOn requires
  const originalElementFromPoint = document.elementFromPoint;

  beforeEach(() => {
    // happy-dom has no layout engine: give every element a fixed box so grid math is deterministic.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rectAt(0));
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    (document as any).elementFromPoint = originalElementFromPoint;
  });

  it('moves a timed block to another day column and slot', () => {
    const onEventMove = vi.fn<NonNullable<CalendarProps['onEventMove']>>();
    const { query } = renderWeek({ onEventMove });
    const nextColumn = query('[data-calendar-timecol="2026-03-11"]');
    // oxlint-disable-next-line vitest/prefer-spy-on -- happy-dom may not define elementFromPoint, which vi.spyOn requires
    (document as any).elementFromPoint = vi.fn<(x: number, y: number) => Element | null>(() => nextColumn);

    fireEvent.pointerDown(query('[data-calendar-event="evt-1"]'), { button: 0, clientX: 10, clientY: 588 });
    fireEvent.pointerMove(window, { clientX: 120, clientY: 652 });
    expect(query('[data-calendar-slot-target]')).toBeTruthy();
    fireEvent.pointerUp(window, { clientX: 120, clientY: 652 });

    expect(onEventMove).toHaveBeenCalledOnce();
    const [[movedEvent, range]] = onEventMove.mock.calls;
    expect(movedEvent.id).toBe('evt-1');
    expect(range.start.getDate()).toBe(11);
    expect(range.end.getTime() - range.start.getTime()).toBe(30 * 60_000);
  });

  it('settles back without moving when a slot drag is released over no column', () => {
    const onEventMove = vi.fn<NonNullable<CalendarProps['onEventMove']>>();
    const { query } = renderWeek({ onEventMove });
    // oxlint-disable-next-line vitest/prefer-spy-on -- happy-dom may not define elementFromPoint, which vi.spyOn requires
    (document as any).elementFromPoint = vi.fn<(x: number, y: number) => Element | null>(() => null);

    fireEvent.pointerDown(query('[data-calendar-event="evt-1"]'), { button: 0, clientX: 10, clientY: 588 });
    fireEvent.pointerMove(window, { clientX: 120, clientY: 652 });
    fireEvent.pointerUp(window, { clientX: 120, clientY: 652 });

    expect(onEventMove).not.toHaveBeenCalled();
  });

  it('resizes a block from its bottom handle', () => {
    const onEventResize = vi.fn<NonNullable<CalendarProps['onEventResize']>>();
    const { query } = renderWeek({ onEventResize });
    // Column far above the pointer: the resized edge clamps to the end of the day.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rectAt(-5000));

    fireEvent.pointerDown(query('[data-calendar-resize="end:evt-1"]'), { button: 0, clientX: 10, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 10, clientY: 140 });
    expect(query('[data-calendar-resize-label]')).toBeTruthy();
    fireEvent.pointerUp(window, { clientX: 10, clientY: 140 });

    expect(onEventResize).toHaveBeenCalledOnce();
    const [[resized, range]] = onEventResize.mock.calls;
    expect(resized.id).toBe('evt-1');
    expect(range.start).toStrictEqual(start);
    expect(range.end.getTime()).toBeGreaterThan(events[0].end!.getTime());
  });

  it('does not resize when the preview lands on the original range', () => {
    const onEventResize = vi.fn<NonNullable<CalendarProps['onEventResize']>>();
    const { query } = renderWeek({ onEventResize });
    // Pointer at the column top: the end edge clamps to its one-slot minimum, which is the original 30 minutes.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rectAt(100));

    fireEvent.pointerDown(query('[data-calendar-resize="end:evt-1"]'), { button: 0, clientX: 10, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 10, clientY: 140 });
    fireEvent.pointerUp(window, { clientX: 10, clientY: 140 });

    expect(onEventResize).not.toHaveBeenCalled();
  });

  it('reverts a resize on Escape', () => {
    const onEventResize = vi.fn<NonNullable<CalendarProps['onEventResize']>>();
    const { query, container } = renderWeek({ onEventResize });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rectAt(-5000));

    fireEvent.pointerDown(query('[data-calendar-resize="end:evt-1"]'), { button: 0, clientX: 10, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 10, clientY: 140 });
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(window, { clientX: 10, clientY: 140 });

    expect(onEventResize).not.toHaveBeenCalled();
    expect(container.querySelector('[data-calendar-resize-label]')).toBeNull();
  });

  it('drags on the empty grid to sketch a range and opens the editor', async () => {
    const onEventCreate = vi.fn<NonNullable<CalendarProps['onEventCreate']>>();
    const { query, container } = renderWeek({ onEventCreate });
    const column = query('[data-calendar-timecol="2026-03-12"]');

    fireEvent.pointerDown(column, { button: 0, clientX: 10, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 10, clientY: 300 });
    expect(query('[data-calendar-create-draft]')).toBeTruthy();
    fireEvent.pointerUp(window, { clientX: 10, clientY: 300 });

    await waitFor(() => {
      expect(container.querySelector('[data-calendar-editor-block]')).toBeTruthy();
    });
  });

  it('drops the sketch on Escape', () => {
    const { query, container } = renderWeek({ onEventCreate: vi.fn<NonNullable<CalendarProps['onEventCreate']>>() });

    fireEvent.pointerDown(query('[data-calendar-timecol="2026-03-12"]'), { button: 0, clientX: 10, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 10, clientY: 300 });
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(container.querySelector('[data-calendar-create-draft]')).toBeNull();
  });

  it('reports a tap on the empty grid as a date selection', () => {
    const onDateSelect = vi.fn<NonNullable<CalendarProps['onDateSelect']>>();
    const { query } = renderWeek({ onDateSelect });

    fireEvent.pointerDown(query('[data-calendar-timecol="2026-03-12"]'), { button: 0, clientX: 10, clientY: 100 });
    fireEvent.pointerUp(window, { clientX: 10, clientY: 100 });

    expect(onDateSelect).toHaveBeenCalledOnce();
    expect(onDateSelect.mock.calls[0][0].getDate()).toBe(12);
  });

  it('ignores secondary-button presses on the grid and on handles', () => {
    const onDateSelect = vi.fn<NonNullable<CalendarProps['onDateSelect']>>();
    const onEventResize = vi.fn<NonNullable<CalendarProps['onEventResize']>>();
    const { query, container } = renderWeek({ onDateSelect, onEventResize });

    fireEvent.pointerDown(query('[data-calendar-timecol="2026-03-12"]'), { button: 2, clientX: 10, clientY: 100 });
    fireEvent.pointerDown(query('[data-calendar-resize="start:evt-1"]'), { button: 2, clientX: 10, clientY: 100 });
    fireEvent.pointerUp(window, { clientX: 10, clientY: 100 });

    expect(onDateSelect).not.toHaveBeenCalled();
    expect(container.querySelector('[data-calendar-resize-label]')).toBeNull();
  });

  it('opens the editor from the keyboard on the focused slot', async () => {
    const { query, container } = renderWeek({ onEventCreate: vi.fn<NonNullable<CalendarProps['onEventCreate']>>() });
    const body = query('[data-calendar-body="week"]');

    fireEvent.keyDown(body, { key: 'ArrowRight' });
    fireEvent.keyDown(body, { key: 'Enter' });

    await waitFor(() => {
      expect(container.querySelector('[data-calendar-editor-block]')).toBeTruthy();
    });
  });

  it('selects the focused slot start on Enter when creating is not wired', () => {
    const onDateSelect = vi.fn<NonNullable<CalendarProps['onDateSelect']>>();
    const { query } = renderWeek({ onDateSelect });
    const body = query('[data-calendar-body="week"]');

    fireEvent.keyDown(body, { key: 'ArrowRight' });
    fireEvent.keyDown(body, { key: 'Enter' });

    expect(onDateSelect).toHaveBeenCalledOnce();
    expect(onDateSelect.mock.calls[0][0].getHours()).toBe(9);
  });

  it('activates an event from the keyboard with Enter and Space only', () => {
    const onEventClick = vi.fn<NonNullable<CalendarProps['onEventClick']>>();
    const { query } = renderWeek({ onEventClick });
    const block = query('[data-calendar-event="evt-1"]');

    fireEvent.keyDown(block, { key: 'Tab' });
    expect(onEventClick).not.toHaveBeenCalled();
    fireEvent.keyDown(block, { key: 'Enter' });
    fireEvent.keyDown(block, { key: ' ' });

    expect(onEventClick).toHaveBeenCalledTimes(2);
  });
});
