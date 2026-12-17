import { describe, expect, it } from 'vitest';

import { isActivationKey, sessionKeyAction, shouldLiftOnKey, sortableHandleId } from './sortable-keys';

describe(sessionKeyAction, () => {
  it('maps the keys that drive a lift session', () => {
    expect(sessionKeyAction('Escape')).toBe('cancel');
    expect(sessionKeyAction('ArrowDown')).toBe('down');
    expect(sessionKeyAction('ArrowUp')).toBe('up');
    expect(sessionKeyAction(' ')).toBe('drop');
    expect(sessionKeyAction('Enter')).toBe('drop');
  });

  it('leaves every other key alone', () => {
    expect(sessionKeyAction('a')).toBeUndefined();
  });
});

describe(isActivationKey, () => {
  it('accepts space and enter only', () => {
    expect(isActivationKey(' ')).toBe(true);
    expect(isActivationKey('Enter')).toBe(true);
    expect(isActivationKey('Tab')).toBe(false);
  });
});

describe(shouldLiftOnKey, () => {
  it('lifts only when enabled, idle and the key matches', () => {
    expect(shouldLiftOnKey(true, false, ' ', [' '])).toBe(true);
    expect(shouldLiftOnKey(false, false, ' ', [' '])).toBe(false);
    expect(shouldLiftOnKey(true, true, ' ', [' '])).toBe(false);
    expect(shouldLiftOnKey(true, false, 'Enter', [' '])).toBe(false);
  });
});

describe(sortableHandleId, () => {
  it('reads the id from the nearest handle ancestor', () => {
    const handle = document.createElement('div');
    handle.dataset.sortableHandle = 'row-1';
    const inner = document.createElement('span');
    handle.append(inner);
    expect(sortableHandleId(inner)).toBe('row-1');
  });

  it('is empty for a handle without an id and null outside any handle or for non-elements', () => {
    const bare = document.createElement('div');
    bare.dataset.sortableHandle = '';
    expect(sortableHandleId(bare)).toBe('');
    expect(sortableHandleId(document.createElement('div'))).toBeNull();
    expect(sortableHandleId(null)).toBeNull();
  });
});
