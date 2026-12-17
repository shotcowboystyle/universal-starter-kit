import { describe, expect, it } from 'vitest';

import { popupPlacement } from './popup-placement';

const viewport = { width: 1000, height: 800 };

describe(popupPlacement, () => {
  it('opens below the caret when the menu fits', () => {
    expect(
      popupPlacement({ rect: { left: 100, top: 100, bottom: 120 }, menuHeight: 200, viewport, popupWidth: 220 }),
    ).toStrictEqual({ left: 100, top: 124 });
  });

  it('flips above the caret when it would overflow the bottom and there is room above', () => {
    expect(
      popupPlacement({ rect: { left: 100, top: 700, bottom: 720 }, menuHeight: 200, viewport, popupWidth: 220 }),
    ).toStrictEqual({ left: 100, top: 496 });
  });

  it('stays below when it overflows but there is no room above either', () => {
    expect(
      popupPlacement({ rect: { left: 100, top: 100, bottom: 120 }, menuHeight: 700, viewport, popupWidth: 220 }).top,
    ).toBe(124);
  });

  it('keeps the menu inside the right edge, with a margin', () => {
    expect(
      popupPlacement({ rect: { left: 950, top: 100, bottom: 120 }, menuHeight: 200, viewport, popupWidth: 220 }).left,
    ).toBe(772);
  });

  it('never pushes the menu past the left margin', () => {
    expect(
      popupPlacement({
        rect: { left: 950, top: 100, bottom: 120 },
        menuHeight: 200,
        viewport: { width: 200, height: 800 },
        popupWidth: 220,
      }).left,
    ).toBe(8);
  });
});
