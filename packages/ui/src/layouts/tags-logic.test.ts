import { describe, expect, it } from 'vitest';

import { acceptableTagName, listboxRowAria, resolveTagKey, stepActiveIndex } from './tags-logic';

const base = { key: 'x', composing: false, inputValue: '', trimmedInput: '', canBackspaceRemove: false };

describe(resolveTagKey, () => {
  it('maps navigation and commit keys', () => {
    expect(resolveTagKey({ ...base, key: 'ArrowDown' })).toBe('down');
    expect(resolveTagKey({ ...base, key: 'ArrowUp' })).toBe('up');
    expect(resolveTagKey({ ...base, key: 'Enter' })).toBe('enter');
    expect(resolveTagKey({ ...base, key: 'Escape' })).toBe('escape');
  });

  it('ignores every key while an IME composition is in progress', () => {
    expect(resolveTagKey({ ...base, key: 'Enter', composing: true })).toBe('none');
  });

  it('removes the last tag on Backspace only from an empty input that may remove', () => {
    expect(resolveTagKey({ ...base, key: 'Backspace', canBackspaceRemove: true })).toBe('remove-last');
    expect(resolveTagKey({ ...base, key: 'Backspace', canBackspaceRemove: false })).toBe('none');
    expect(resolveTagKey({ ...base, key: 'Backspace', inputValue: 'a', canBackspaceRemove: true })).toBe('none');
  });

  it('adds the typed text on comma only when there is text', () => {
    expect(resolveTagKey({ ...base, key: ',', trimmedInput: 'a' })).toBe('add-typed');
    expect(resolveTagKey({ ...base, key: ',' })).toBe('none');
    expect(resolveTagKey({ ...base, key: 'a' })).toBe('none');
  });
});

describe(stepActiveIndex, () => {
  it('has no highlight when there are no options', () => {
    expect(stepActiveIndex(2, 0, 'down')).toBe(-1);
  });

  it('enters the list from the matching end and clamps at the other', () => {
    expect(stepActiveIndex(-1, 3, 'down')).toBe(0);
    expect(stepActiveIndex(-1, 3, 'up')).toBe(2);
    expect(stepActiveIndex(2, 3, 'down')).toBe(2);
    expect(stepActiveIndex(0, 3, 'up')).toBe(0);
    expect(stepActiveIndex(1, 3, 'down')).toBe(2);
    expect(stepActiveIndex(1, 3, 'up')).toBe(0);
  });
});

describe(acceptableTagName, () => {
  const applied = new Set(['react']);

  it('returns the trimmed name when it can be added', () => {
    expect(acceptableTagName('  vue ', true, applied)).toBe('vue');
  });

  it('rejects empty, disallowed and already applied names (case-insensitive)', () => {
    expect(acceptableTagName('   ', true, applied)).toBeNull();
    expect(acceptableTagName('vue', false, applied)).toBeNull();
    expect(acceptableTagName('React', true, applied)).toBeNull();
  });
});

describe(listboxRowAria, () => {
  it('marks the create row as a labelled button', () => {
    const create = listboxRowAria('create', 'Create "a"', true, 'lb', 0);
    expect(create).toMatchObject({
      id: 'lb-opt-0',
      role: 'button',
      'aria-label': 'Create "a"',
      'data-active': true,
    });
    expect(create['aria-selected']).toBeUndefined();
  });

  it('marks suggestions as options carrying the selected state', () => {
    const suggestion = listboxRowAria('suggestion', 'a', false, 'lb', 2);
    expect(suggestion).toMatchObject({
      id: 'lb-opt-2',
      role: 'option',
      'aria-selected': false,
    });
    expect(suggestion['aria-label']).toBeUndefined();
    expect(suggestion['data-active']).toBeUndefined();
  });
});
