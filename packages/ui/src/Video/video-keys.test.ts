import { describe, expect, it } from 'vitest';

import { seekBarKeyTarget, stageKeyAction } from './video-keys';

const media = { currentTime: 20, duration: 100 };

describe(stageKeyAction, () => {
  it.each([
    [' ', 'togglePlay'],
    ['k', 'togglePlay'],
    ['K', 'togglePlay'],
    ['m', 'toggleMuted'],
    ['M', 'toggleMuted'],
    ['f', 'toggleFullscreen'],
    ['F', 'toggleFullscreen'],
  ])('%s runs %s', (key, command) => {
    expect(stageKeyAction({ key }, media, true)).toStrictEqual({ type: 'run', command });
  });

  it('seeks five seconds either way, clamped to the media', () => {
    expect(stageKeyAction({ key: 'ArrowRight' }, media, true)).toStrictEqual({ type: 'seek', time: 25 });
    expect(stageKeyAction({ key: 'ArrowLeft' }, media, true)).toStrictEqual({ type: 'seek', time: 15 });
    expect(stageKeyAction({ key: 'ArrowLeft' }, { currentTime: 2, duration: 100 }, true)).toStrictEqual({
      type: 'seek',
      time: 0,
    });
    expect(stageKeyAction({ key: 'ArrowRight' }, { currentTime: 98, duration: 100 }, true)).toStrictEqual({
      type: 'seek',
      time: 100,
    });
  });

  it('jumps to the ends with Home and End', () => {
    expect(stageKeyAction({ key: 'Home' }, media, true)).toStrictEqual({ type: 'seek', time: 0 });
    expect(stageKeyAction({ key: 'End' }, media, true)).toStrictEqual({ type: 'seek', time: 100 });
  });

  it('treats an unknown duration or position as zero', () => {
    expect(stageKeyAction({ key: 'End' }, { currentTime: Number.NaN, duration: Number.NaN }, true)).toStrictEqual({
      type: 'seek',
      time: 0,
    });
  });

  it('ignores unmapped keys, missing keys, missing media and disabled controls', () => {
    expect(stageKeyAction({ key: 'x' }, media, true)).toBeUndefined();
    expect(stageKeyAction({}, media, true)).toBeUndefined();
    expect(stageKeyAction({ key: 'm' }, null, true)).toBeUndefined();
    expect(stageKeyAction({ key: 'm' }, media, false)).toBeUndefined();
  });

  it('leaves keys to a nested control but handles keys on the stage itself', () => {
    const stage = document.createElement('div');
    const slider = document.createElement('div');
    slider.setAttribute('role', 'slider');
    const plain = document.createElement('span');
    stage.append(slider, plain);
    expect(stageKeyAction({ key: 'm', target: slider, currentTarget: stage }, media, true)).toBeUndefined();
    expect(stageKeyAction({ key: 'm', target: stage, currentTarget: stage }, media, true)).toStrictEqual({
      type: 'run',
      command: 'toggleMuted',
    });
    expect(stageKeyAction({ key: 'm', target: plain, currentTarget: stage }, media, true)).toStrictEqual({
      type: 'run',
      command: 'toggleMuted',
    });
  });
});

describe(seekBarKeyTarget, () => {
  it('steps one second on short media and five on long media', () => {
    expect(seekBarKeyTarget('ArrowRight', 5, 10)).toBe(6);
    expect(seekBarKeyTarget('ArrowRight', 5, 60)).toBe(10);
    expect(seekBarKeyTarget('ArrowUp', 5, 60)).toBe(10);
    expect(seekBarKeyTarget('ArrowLeft', 5, 10)).toBe(4);
    expect(seekBarKeyTarget('ArrowDown', 5, 60)).toBe(0);
  });

  it('clamps to the bounds and jumps with Home / End', () => {
    expect(seekBarKeyTarget('ArrowRight', 59, 60)).toBe(60);
    expect(seekBarKeyTarget('ArrowLeft', 0.5, 10)).toBe(0);
    expect(seekBarKeyTarget('Home', 30, 60)).toBe(0);
    expect(seekBarKeyTarget('End', 30, 60)).toBe(60);
  });

  it('ignores other keys, an undefined key and unmeasured media', () => {
    expect(seekBarKeyTarget('a', 5, 60)).toBeUndefined();
    expect(seekBarKeyTarget(undefined, 5, 60)).toBeUndefined();
    expect(seekBarKeyTarget('Home', 0, 0)).toBeUndefined();
  });
});
