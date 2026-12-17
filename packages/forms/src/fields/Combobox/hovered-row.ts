/** Marks each combobox option row with its navigation index. */
export const COMBOBOX_ROW_SELECTOR = '[data-combobox-index]';

/** The navigation index of the option row containing `element`, or null when it is outside the rows or out of range. */
export const hoveredRowIndex = (element: Element | null, rowCount: number): number | null => {
  const index = element?.closest?.<HTMLElement>(COMBOBOX_ROW_SELECTOR)?.dataset.comboboxIndex;
  if (index == null) {
    return null;
  }
  const row = Number(index);
  return row >= 0 && row < rowCount ? row : null;
};

/** The element at (x, y), only when it lies inside `root`. */
export const elementWithin = (root: Element | null, x: number, y: number): Element | null => {
  const element = document.elementFromPoint(x, y);
  return root !== null && element !== null && root.contains(element) ? element : null;
};
