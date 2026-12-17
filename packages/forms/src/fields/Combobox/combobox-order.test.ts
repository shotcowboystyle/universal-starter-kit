import { describe, expect, it } from 'vitest';

import { createFirstOpenOrder, resetFirstOpenOrder, sortForOpenList } from './combobox-order';

const filtered = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
  { value: 'c', label: 'C' },
];
const input = { filtered, filter: '', open: true, multiple: true, value: ['c'] };

describe(sortForOpenList, () => {
  it('pins the selected rows first on a multi-select first open and never reorders after', () => {
    const order = createFirstOpenOrder();
    const first = sortForOpenList(order, input);
    expect(first.map((o) => o.value)).toStrictEqual(['c', 'a', 'b']);
    expect(sortForOpenList(order, { ...input, value: ['a', 'c'] })).toBe(first);
  });

  it('keeps natural order for single-select and while closed', () => {
    expect(sortForOpenList(createFirstOpenOrder(), { ...input, multiple: false })).toBe(filtered);
    expect(sortForOpenList(createFirstOpenOrder(), { ...input, open: false })).toBe(filtered);
  });

  it('keeps natural order once the user searched, even after clearing the query', () => {
    const order = createFirstOpenOrder();
    expect(sortForOpenList(order, { ...input, filter: 'a' })).toBe(filtered);
    expect(sortForOpenList(order, input)).toBe(filtered);
  });

  it('pins afresh after a reset', () => {
    const order = createFirstOpenOrder();
    sortForOpenList(order, { ...input, filter: 'a' });
    resetFirstOpenOrder(order);
    expect(sortForOpenList(order, input).map((o) => o.value)).toStrictEqual(['c', 'a', 'b']);
  });
});
