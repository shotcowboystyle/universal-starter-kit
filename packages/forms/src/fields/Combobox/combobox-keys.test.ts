import { describe, expect, it } from 'vitest';

import { commitDecision, edgeIndex, isCommitKey, navKeyAction, stepActiveIndex, vimKeyAction } from './combobox-keys';

const base = {
  key: 'Enter',
  activeIndex: 1,
  optionCount: 3,
  showCreateOption: false,
  multiple: false,
  hasSelectedSinceOpen: false,
};

describe(stepActiveIndex, () => {
  it('wraps in both directions and starts from the ends when nothing is highlighted', () => {
    expect(stepActiveIndex(null, true, 3)).toBe(0);
    expect(stepActiveIndex(null, false, 3)).toBe(2);
    expect(stepActiveIndex(2, true, 3)).toBe(0);
    expect(stepActiveIndex(0, false, 3)).toBe(2);
    expect(stepActiveIndex(1, true, 3)).toBe(2);
    expect(stepActiveIndex(1, false, 3)).toBe(0);
  });
});

describe(navKeyAction, () => {
  it('maps arrows, vim keys and Home/End and ignores the rest', () => {
    expect(navKeyAction('ArrowDown')).toBe('down');
    expect(navKeyAction('j')).toBe('down');
    expect(navKeyAction('ArrowUp')).toBe('up');
    expect(navKeyAction('k')).toBe('up');
    expect(navKeyAction('Home')).toBe('home');
    expect(navKeyAction('End')).toBe('end');
    expect(navKeyAction('a')).toBeUndefined();
  });
});

describe(edgeIndex, () => {
  it('jumps to the first row or the last, never below zero', () => {
    expect(edgeIndex('home', 4)).toBe(0);
    expect(edgeIndex('end', 4)).toBe(3);
    expect(edgeIndex('end', 0)).toBe(0);
  });
});

describe(commitDecision, () => {
  it('creates when the create row is highlighted', () => {
    expect(commitDecision({ ...base, showCreateOption: true, activeIndex: 3 })).toStrictEqual({ type: 'create' });
  });

  it('picks the highlighted option and closes a single-select on Enter and Space', () => {
    expect(commitDecision(base)).toStrictEqual({ type: 'select', index: 1, close: true });
    expect(commitDecision({ ...base, key: ' ' })).toStrictEqual({ type: 'select', index: 1, close: true });
  });

  it('keeps a multi-select open on Space but closes on Enter', () => {
    expect(commitDecision({ ...base, multiple: true, key: ' ' })).toStrictEqual({
      type: 'select',
      index: 1,
      close: false,
    });
    expect(commitDecision({ ...base, multiple: true })).toStrictEqual({ type: 'select', index: 1, close: true });
  });

  it('closes a multi-select Enter once something was picked', () => {
    expect(commitDecision({ ...base, multiple: true, hasSelectedSinceOpen: true })).toStrictEqual({ type: 'close' });
  });

  it('closes when no row is highlighted or the index is out of range', () => {
    expect(commitDecision({ ...base, activeIndex: null })).toStrictEqual({ type: 'close' });
    expect(commitDecision({ ...base, activeIndex: 3 })).toStrictEqual({ type: 'close' });
  });
});

describe(vimKeyAction, () => {
  it('maps only j and k', () => {
    expect(vimKeyAction('j')).toBe('down');
    expect(vimKeyAction('k')).toBe('up');
    expect(vimKeyAction('ArrowDown')).toBeUndefined();
  });
});

describe(isCommitKey, () => {
  it('is Enter or Space', () => {
    expect(isCommitKey('Enter')).toBe(true);
    expect(isCommitKey(' ')).toBe(true);
    expect(isCommitKey('a')).toBe(false);
  });
});
