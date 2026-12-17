import { describe, expect, it } from 'vitest';

import { alignRowOverTrigger, idealOverlayTop, pinnedExtent } from './select-overlay';

describe(idealOverlayTop, () => {
  const base = { triggerTop: 300, triggerBottom: 344, itemOffsetTop: 40, totalContentHeight: 200 };

  it('covers the trigger with the selected row', () => {
    expect(idealOverlayTop({ ...base, hasSelection: true, isDropup: true })).toBe(260);
  });

  it('hangs a selection-less dropup from the trigger bottom, and a dropdown from the first row', () => {
    expect(idealOverlayTop({ ...base, hasSelection: false, isDropup: true })).toBe(144);
    expect(idealOverlayTop({ ...base, hasSelection: false, isDropup: false })).toBe(260);
  });
});

describe(pinnedExtent, () => {
  it('clamps into the viewport padding and keeps a minimum height', () => {
    const common = { totalContentHeight: 400, viewportHeight: 800, viewportPadding: 10 };
    expect(pinnedExtent({ ...common, idealTop: -50 })).toStrictEqual({ pinnedTop: 10, pinnedHeight: 340 });
    expect(pinnedExtent({ ...common, idealTop: 700 })).toStrictEqual({ pinnedTop: 700, pinnedHeight: 120 });
  });
});

describe(alignRowOverTrigger, () => {
  const base = {
    top: 100,
    itemOffsetTop: 60,
    triggerTop: 120,
    scrollTop: 0,
    maxScrollTop: 200,
    totalContentHeight: 500,
    viewportHeight: 800,
    viewportPadding: 10,
  };

  it('scrolls to line the row up when the range allows it', () => {
    expect(alignRowOverTrigger(base)).toStrictEqual({ scrollTo: 40, adjusted: null });
  });

  it('does nothing when the scroll position already matches', () => {
    expect(alignRowOverTrigger({ ...base, scrollTop: 40 })).toStrictEqual({ scrollTo: null, adjusted: null });
  });

  it('moves the box by the unreachable deficit when the scroll range runs out', () => {
    const result = alignRowOverTrigger({ ...base, maxScrollTop: 10 });
    expect(result.scrollTo).toBe(10);
    expect(result.adjusted).toStrictEqual({ top: 70, maxHeight: 490 });
  });

  it('keeps the adjusted box inside the viewport padding', () => {
    const result = alignRowOverTrigger({ ...base, top: 20, itemOffsetTop: 300, triggerTop: 90, maxScrollTop: 0 });
    expect(result.adjusted?.top).toBe(10);
  });
});
