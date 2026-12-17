import { describe, expect, it } from 'vitest';

import { canLoadMore, isNearListEnd, loadMoreStep, nativeLoadMoreDue } from './load-more';

const handler = () => {};

describe(canLoadMore, () => {
  it('needs a handler, more pages and nothing loading', () => {
    expect(canLoadMore({ onLoadMore: handler, hasMore: true })).toBe(true);
    expect(canLoadMore({ hasMore: true })).toBe(false);
    expect(canLoadMore({ onLoadMore: handler })).toBe(false);
    expect(canLoadMore({ onLoadMore: handler, hasMore: true, loading: true })).toBe(false);
  });
});

describe(loadMoreStep, () => {
  it('fires once on reaching the end and stays quiet while it remains there', () => {
    const first = loadMoreStep({ enabled: true, nearEnd: true, triggered: false });
    expect(first).toStrictEqual({ call: true, triggered: true });
    expect(loadMoreStep({ enabled: true, nearEnd: true, triggered: first.triggered })).toStrictEqual({
      call: false,
      triggered: true,
    });
  });

  it('re-arms after scrolling back out of the end', () => {
    expect(loadMoreStep({ enabled: true, nearEnd: false, triggered: true })).toStrictEqual({
      call: false,
      triggered: false,
    });
  });

  it('leaves the trigger state alone while disabled', () => {
    expect(loadMoreStep({ enabled: false, nearEnd: true, triggered: false })).toStrictEqual({
      call: false,
      triggered: false,
    });
    expect(loadMoreStep({ enabled: false, nearEnd: false, triggered: true })).toStrictEqual({
      call: false,
      triggered: true,
    });
  });
});

const list = (scrollHeight: number, scrollTop: number, clientHeight: number) =>
  ({ scrollHeight, scrollTop, clientHeight }) as HTMLElement;

describe(isNearListEnd, () => {
  it('is near when under 100px remain', () => {
    expect(isNearListEnd(list(1000, 850, 100))).toBe(true);
    expect(isNearListEnd(list(1000, 700, 100))).toBe(false);
  });
});

describe(nativeLoadMoreDue, () => {
  const metrics = { layoutHeight: 600, offsetY: 450, contentHeight: 1100 };

  it('is due near the end while enabled', () => {
    expect(nativeLoadMoreDue({ enabled: true, ...metrics })).toBe(true);
    expect(nativeLoadMoreDue({ enabled: true, ...metrics, offsetY: 100 })).toBe(false);
  });

  it('is never due while disabled', () => {
    expect(nativeLoadMoreDue({ enabled: false, ...metrics })).toBe(false);
  });
});
