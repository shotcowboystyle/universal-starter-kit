import { afterEach, describe, expect, it, vi } from 'vitest';

import { runFrameLoop } from './kanban-shared';

interface FrameHandle {
  current: number | null;
}

const stubFrames = () => {
  const pending: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => pending.push(run));
  const flush = () => {
    const [next] = pending.splice(0, 1);
    next(0);
  };
  return { flush, pending };
};

describe(runFrameLoop, () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps scheduling frames while the frame function returns true', () => {
    const { flush, pending } = stubFrames();
    const handle: FrameHandle = { current: null };
    const frame = vi.fn<() => boolean>(() => true);
    runFrameLoop(handle, frame);
    expect(handle.current).not.toBeNull();
    flush();
    flush();
    expect(frame).toHaveBeenCalledTimes(2);
    expect(pending).toHaveLength(1);
  });

  it('clears the handle and stops once the frame function returns false', () => {
    const { flush, pending } = stubFrames();
    const handle: FrameHandle = { current: null };
    runFrameLoop(handle, () => false);
    flush();
    expect(handle.current).toBeNull();
    expect(pending).toHaveLength(0);
  });
});
