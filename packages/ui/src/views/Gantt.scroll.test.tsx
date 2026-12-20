import { setTimeout as delay } from 'node:timers/promises';

import { renderWithProviders } from '@repo/test-utils';
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GanttView } from './Gantt';
import type { GanttTask } from './Gantt';
import { addDays, computeGanttRange, dateToX, rangeDays, startOfDay } from './gantt-math';

// Match the Carousel layout harness: Tamagui v3 measures onLayout with
// getBoundingClientRect on mount; its re-measure loop needs a real web target,
// so `relayout` replays the scroller's onLayout with the current width.
let viewportWidth = 178;
Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
  configurable: true,
  writable: true,
  value: () =>
    ({ x: 0, y: 0, left: 0, top: 0, right: viewportWidth, bottom: 240, width: viewportWidth, height: 240 }) as DOMRect,
});
Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
  configurable: true,
  get: () => viewportWidth,
});
Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
  configurable: true,
  get: () => 240,
});
/** The onLayout event shape the tests replay. */
interface LayoutPayload {
  nativeEvent: { layout: { x: number; y: number; width: number; height: number } };
}

const scrollerLayout = vi.hoisted(() => ({ handler: undefined as ((event: LayoutPayload) => void) | undefined }));
vi.mock<object>(import('../ScrollView'), async () => {
  const { ScrollView } = await import('tamagui');
  const { createElement } = await import('react');
  type Props = Parameters<typeof ScrollView>[0];
  return {
    ScrollView: (props: Props) => {
      scrollerLayout.handler = props.onLayout as ((event: LayoutPayload) => void) | undefined;
      return createElement(ScrollView, props);
    },
  };
});
const scrollCalls: number[] = [];
Object.defineProperty(HTMLElement.prototype, 'scroll', {
  configurable: true,
  writable: true,
  value(options: { left?: number }) {
    if (options.left !== undefined) {
      scrollCalls.push(options.left);
    }
  },
});

const today = startOfDay(new Date());
const tasks: GanttTask[] = [{ id: 'track', title: 'Track', start: addDays(today, -44), end: addDays(today, 19) }];
const range = computeGanttRange([{ start: tasks[0].start!, end: tasks[0].end! }], 'week', today);
const chartWidth = rangeDays(range) * 24;
const anchorX = dateToX(today, range.start, 24);

const flushLayout = async () => {
  await act(async () => {
    await delay(0);
  });
};

describe('Gantt.scroll suite', () => {
  beforeEach(() => {
    viewportWidth = 178;
    scrollCalls.length = 0;
  });
  afterEach(() => {
    cleanup();
    document.documentElement.removeAttribute('dir');
  });

  describe('Gantt measured viewport anchoring', () => {
    it('reanchors a narrow LTR mount after layout so the marker is inside the viewport', async () => {
      renderWithProviders(
        <GanttView
          tasks={tasks}
          initialDate={today}
          markerDate={today}
        />,
      );
      await flushLayout();
      const left = scrollCalls.at(-1)!;
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left).toBeLessThanOrEqual(chartWidth - viewportWidth);
      expect(anchorX + 12 - left).toBeGreaterThanOrEqual(0);
      expect(anchorX + 12 - left).toBeLessThan(viewportWidth);
    });

    it('keeps the narrow RTL marker inside the mirrored viewport', async () => {
      document.documentElement.setAttribute('dir', 'rtl');
      renderWithProviders(
        <GanttView
          tasks={tasks}
          initialDate={today}
          markerDate={today}
        />,
      );
      await flushLayout();
      const markerLeft = chartWidth - anchorX - 12 - scrollCalls.at(-1)!;
      expect(markerLeft).toBeGreaterThanOrEqual(0);
      expect(markerLeft).toBeLessThan(viewportWidth);
    });

    it('retains its pending anchor through a hidden zero-width first layout', async () => {
      viewportWidth = 0;
      renderWithProviders(
        <GanttView
          tasks={tasks}
          initialDate={today}
          markerDate={today}
        />,
      );
      await flushLayout();
      viewportWidth = 178;
      await act(async () => {
        scrollerLayout.handler?.({ nativeEvent: { layout: { x: 0, y: 0, width: viewportWidth, height: 240 } } });
        await delay(0);
      });
      const markerLeft = anchorX + 12 - scrollCalls.at(-1)!;
      expect(markerLeft).toBeGreaterThanOrEqual(0);
      expect(markerLeft).toBeLessThan(viewportWidth);
    });

    it('preserves the desktop anchor inset', async () => {
      viewportWidth = 820;
      renderWithProviders(
        <GanttView
          tasks={tasks}
          initialDate={today}
        />,
      );
      await flushLayout();
      expect(scrollCalls.at(-1)).toBe(anchorX - 180);
    });

    it('clamps a range-end anchor to the measured scroll extent', async () => {
      viewportWidth = 820;
      renderWithProviders(
        <GanttView
          tasks={tasks}
          initialDate={addDays(range.end, -1)}
        />,
      );
      await flushLayout();
      expect(scrollCalls.at(-1)).toBeLessThanOrEqual(chartWidth - viewportWidth);
    });

    it('uses the measured viewport for the Today action', async () => {
      const result = renderWithProviders(
        <GanttView
          tasks={tasks}
          initialDate={range.start}
        />,
      );
      await flushLayout();
      scrollCalls.length = 0;
      fireEvent.click(result.getByRole('button', { name: 'Today' }));
      const markerLeft = anchorX + 12 - scrollCalls.at(-1)!;
      expect(markerLeft).toBeGreaterThanOrEqual(0);
      expect(markerLeft).toBeLessThan(viewportWidth);
    });
  });
});
