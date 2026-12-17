import { describe, expect, it } from 'vitest';

import { nearestFrame } from './geometry';

const at = (ms: number) => new Date(ms);

describe(nearestFrame, () => {
  const frames = [at(10), at(40), at(25), at(70)];

  it('finds the next frame strictly after the time', () => {
    expect(nearestFrame(at(25), frames, 1)).toStrictEqual(at(40));
    expect(nearestFrame(at(0), frames, 1)).toStrictEqual(at(10));
  });

  it('finds the previous frame strictly before the time', () => {
    expect(nearestFrame(at(40), frames, -1)).toStrictEqual(at(25));
    expect(nearestFrame(at(100), frames, -1)).toStrictEqual(at(70));
  });

  it('returns null when nothing lies in that direction', () => {
    expect(nearestFrame(at(70), frames, 1)).toBeNull();
    expect(nearestFrame(at(10), frames, -1)).toBeNull();
    expect(nearestFrame(at(10), [], 1)).toBeNull();
  });
});
