import { afterEach, describe, expect, it, vi } from 'vitest';

import { elementWithin, hoveredRowIndex } from './hovered-row';

/** A span, nested in a row carrying `index` when given. */
const spanInRow = (index?: number): Element => {
  const span = document.createElement('span');
  const row = document.createElement('div');
  if (index !== undefined) {
    row.dataset.comboboxIndex = String(index);
  }
  row.append(span);
  return span;
};

describe(hoveredRowIndex, () => {
  it('reads the index from the enclosing row, including from a child element', () => {
    expect(hoveredRowIndex(spanInRow(2), 5)).toBe(2);
  });

  it('is null outside any row, for no element, and for out-of-range indices', () => {
    expect(hoveredRowIndex(spanInRow(), 5)).toBeNull();
    expect(hoveredRowIndex(null, 5)).toBeNull();
    expect(hoveredRowIndex(spanInRow(5), 5)).toBeNull();
    expect(hoveredRowIndex(spanInRow(-1), 5)).toBeNull();
  });
});

describe(elementWithin, () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the element under the point only when it is inside the root', () => {
    const root = document.createElement('div');
    const inside = document.createElement('span');
    root.append(inside);
    const outside = document.createElement('p');
    vi.spyOn(document, 'elementFromPoint')
      .mockReturnValueOnce(inside)
      .mockReturnValueOnce(outside)
      .mockReturnValueOnce(null);
    expect(elementWithin(root, 1, 1)).toBe(inside);
    expect(elementWithin(root, 1, 1)).toBeNull();
    expect(elementWithin(root, 1, 1)).toBeNull();
    expect(elementWithin(null, 1, 1)).toBeNull();
  });
});
