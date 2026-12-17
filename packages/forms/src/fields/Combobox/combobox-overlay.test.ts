import { describe, expect, it } from 'vitest';

import { filterBox, initialBox, placePanel, scrollAdjustment, wheelBox } from './combobox-overlay';

const geometry = {
  triggerTop: 300,
  triggerBottom: 340,
  viewportHeight: 800,
  contentHeight: 500,
  isDropup: false,
  coversTrigger: true,
  padding: 16,
};

describe(initialBox, () => {
  it('covers the trigger from its top edge when dropping down', () => {
    expect(initialBox(geometry)).toStrictEqual({ top: 300, height: 484 });
  });

  it('attaches below the trigger when it must not be covered', () => {
    expect(initialBox({ ...geometry, coversTrigger: false })).toStrictEqual({ top: 340, height: 444 });
  });

  it('never goes below the minimum height', () => {
    expect(initialBox({ ...geometry, contentHeight: 20 })).toStrictEqual({ top: 300, height: 120 });
  });

  it('hangs up from the trigger bottom for a covering drop-up and from its top otherwise', () => {
    expect(initialBox({ ...geometry, isDropup: true, contentHeight: 200 })).toStrictEqual({ top: 140, height: 200 });
    expect(initialBox({ ...geometry, isDropup: true, coversTrigger: false, contentHeight: 200 })).toStrictEqual({
      top: 100,
      height: 200,
    });
  });

  it('limits a tall drop-up to the room above the anchor', () => {
    expect(initialBox({ ...geometry, isDropup: true, contentHeight: 900 })).toStrictEqual({ top: 16, height: 324 });
  });
});

describe(wheelBox, () => {
  const wheel = { ...geometry, searchTop: 300, currentHeight: 200, constraint: null } as const;

  it('grows both ways then settles at the trigger top for a covering drop-down', () => {
    expect(wheelBox(wheel)).toStrictEqual({ top: 16, height: 500 });
  });

  it('does not grow up when constrained and keeps the bottom attached for multi-select', () => {
    expect(wheelBox({ ...wheel, constraint: 'no-up' })).toStrictEqual({ top: 300, height: 484 });
    expect(wheelBox({ ...wheel, constraint: 'no-up', coversTrigger: false })).toStrictEqual({ top: 340, height: 484 });
  });

  it('does not grow down when constrained', () => {
    expect(wheelBox({ ...wheel, constraint: 'no-down', contentHeight: 900 })).toStrictEqual({ top: 16, height: 484 });
  });

  it('keeps a drop-up ending at or below its floor', () => {
    expect(wheelBox({ ...wheel, isDropup: true, searchTop: 20, currentHeight: 120, contentHeight: 120 })).toStrictEqual(
      {
        top: 220,
        height: 120,
      },
    );
  });
});

describe(filterBox, () => {
  it('keeps the top and resizes to the content', () => {
    expect(filterBox({ ...geometry, searchTop: 300, typed: true, contentHeight: 150 })).toStrictEqual({
      top: 300,
      height: 150,
    });
  });

  it('stops an untyped drop-up at the trigger bottom', () => {
    expect(filterBox({ ...geometry, isDropup: true, searchTop: 100, typed: false, contentHeight: 900 })).toStrictEqual({
      top: 100,
      height: 240,
    });
    expect(filterBox({ ...geometry, isDropup: true, searchTop: 100, typed: true, contentHeight: 900 })).toStrictEqual({
      top: 100,
      height: 684,
    });
  });
});

describe(placePanel, () => {
  const place = { ...geometry, currentHeight: 100, constraint: null, typed: false } as const;

  it('starts with the initial box, then re-measures, unless the wheel asks for growth', () => {
    expect(placePanel({ ...place, source: 'init', searchTop: null }).kind).toBe('initial');
    expect(placePanel({ ...place, source: 'filter', searchTop: 300 }).kind).toBe('filter');
    expect(placePanel({ ...place, source: 'wheel', searchTop: 300 }).kind).toBe('wheel');
    expect(placePanel({ ...place, source: 'wheel', searchTop: null }).kind).toBe('initial');
  });
});

describe(scrollAdjustment, () => {
  const container = { top: 100, bottom: 300 };

  it('scrolls down by the overshoot past the bottom arrow buffer', () => {
    expect(scrollAdjustment(container, { top: 260, bottom: 300 }, 28)).toStrictEqual({ direction: 'down', delta: 28 });
  });

  it('scrolls up by the shortfall above the top arrow buffer', () => {
    expect(scrollAdjustment(container, { top: 110, bottom: 150 }, 28)).toStrictEqual({ direction: 'up', delta: -18 });
  });

  it('does nothing for a row already clear of both buffers', () => {
    expect(scrollAdjustment(container, { top: 150, bottom: 190 }, 28)).toBeNull();
  });
});
