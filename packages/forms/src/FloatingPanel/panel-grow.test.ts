import { describe, expect, it, vi } from 'vitest';

import { applyPanelScroll, resetPanelGrow } from './panel-grow';
import type { PanelGrowRefs } from './panel-grow';

const makeRefs = (): PanelGrowRefs => ({
  pinnedTopRef: { current: 0 },
  pinnedHeightRef: { current: 0 },
  grownRef: { current: false },
  growUpOnlyRef: { current: false },
  growDownOnlyRef: { current: false },
  lastScrollTopRef: { current: 0 },
});

const scrolled = (scrollTop: number) => {
  const element = document.createElement('div');
  Object.defineProperty(element, 'scrollTop', { value: scrollTop });
  return element;
};

const run = (overrides: Partial<Parameters<typeof applyPanelScroll>[0]> & { scrollTop: number }) => {
  const { scrollTop, ...rest } = overrides;
  const refs = rest.refs ?? makeRefs();
  const reposition = vi.fn<() => void>();
  applyPanelScroll({
    element: scrolled(scrollTop),
    isFill: false,
    initializing: false,
    arrowScrollDirRef: { current: null },
    refs,
    reposition,
    ...rest,
  });
  return { refs, reposition };
};

describe(applyPanelScroll, () => {
  it('ignores scrolling in fill mode', () => {
    const { refs, reposition } = run({ scrollTop: 40, isFill: true });
    expect(refs.lastScrollTopRef.current).toBe(0);
    expect(reposition).not.toHaveBeenCalled();
  });

  it('only records the position while the first layout pass is pending', () => {
    const { refs, reposition } = run({ scrollTop: 40, initializing: true });
    expect(refs.lastScrollTopRef.current).toBe(40);
    expect(refs.grownRef.current).toBe(false);
    expect(reposition).not.toHaveBeenCalled();
  });

  it('turns an arrow press into a one-sided grow', () => {
    const { refs, reposition } = run({ scrollTop: 30, arrowScrollDirRef: { current: 'down' } });
    expect(refs.growUpOnlyRef.current).toBe(true);
    expect(refs.grownRef.current).toBe(false);
    expect(refs.lastScrollTopRef.current).toBe(30);
    expect(reposition).toHaveBeenCalledOnce();
  });

  it('grows on a real scroll and tracks the new position', () => {
    const refs = makeRefs();
    refs.lastScrollTopRef.current = 10;
    const { reposition } = run({ scrollTop: 25, refs });
    expect(refs.grownRef.current).toBe(true);
    expect(refs.lastScrollTopRef.current).toBe(25);
    expect(reposition).toHaveBeenCalledOnce();
  });

  it('leaves the panel alone when the scroll position did not change', () => {
    const refs = makeRefs();
    refs.lastScrollTopRef.current = 25;
    const { reposition } = run({ scrollTop: 25, refs });
    expect(refs.grownRef.current).toBe(false);
    expect(reposition).not.toHaveBeenCalled();
  });
});

describe(resetPanelGrow, () => {
  it('clears every grow ref', () => {
    const refs = makeRefs();
    refs.pinnedTopRef.current = 5;
    refs.pinnedHeightRef.current = 200;
    refs.grownRef.current = true;
    refs.growUpOnlyRef.current = true;
    refs.growDownOnlyRef.current = true;
    refs.lastScrollTopRef.current = 9;
    resetPanelGrow(refs);
    expect(refs).toStrictEqual(makeRefs());
  });
});
