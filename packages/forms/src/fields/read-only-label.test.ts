import { describe, expect, it } from 'vitest';

import { readOnlyLabel } from './read-only-label';

const options = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
];

describe(readOnlyLabel, () => {
  it('shows the label of a single selection', () => {
    expect(readOnlyLabel({ value: 'a', options })).toBe('Alpha');
  });

  it('falls back to valueLabel, then the raw value, for an unlisted selection', () => {
    expect(readOnlyLabel({ value: 'z', options, valueLabel: 'Zed' })).toBe('Zed');
    expect(readOnlyLabel({ value: 'z', options })).toBe('z');
  });

  it('shows a dash for nothing selected', () => {
    expect(readOnlyLabel({ options })).toBe('-');
    expect(readOnlyLabel({ value: '', options })).toBe('-');
    expect(readOnlyLabel({ value: ['a'], options })).toBe('-');
    expect(readOnlyLabel({ options: [{ value: '', label: 'None' }] })).toBe('-');
  });

  it('joins the labels of a multi selection, using the raw value when unlisted', () => {
    expect(readOnlyLabel({ value: ['a', 'b', 'q'], multiple: true, options })).toBe('Alpha, Beta, q');
    expect(readOnlyLabel({ value: [], multiple: true, options })).toBe('-');
  });
});
