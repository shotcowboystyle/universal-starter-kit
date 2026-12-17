import { describe, expect, it } from 'vitest';

import { scrollRowIntoView } from './scroll-row-into-view';

const rectOf = (top: number, bottom: number) => ({ getBoundingClientRect: () => ({ top, bottom }) as DOMRect });

describe(scrollRowIntoView, () => {
  it('scrolls down by the overshoot below and up by the overshoot above, and leaves a visible row alone', () => {
    const container = Object.assign(document.createElement('div'), { scrollTop: 50 });
    container.getBoundingClientRect = rectOf(100, 200).getBoundingClientRect;
    scrollRowIntoView(container, rectOf(190, 230));
    expect(container.scrollTop).toBe(80);
    scrollRowIntoView(container, rectOf(70, 110));
    expect(container.scrollTop).toBe(50);
    scrollRowIntoView(container, rectOf(120, 150));
    expect(container.scrollTop).toBe(50);
  });
});
