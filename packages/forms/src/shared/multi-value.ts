export type SelectionValue = string | string[] | undefined;

/** Normalizes the string | string[] value into a list (empty string means no selection). */
export const toValueArray = (value: SelectionValue): string[] => {
  if (Array.isArray(value)) {
    return value;
  }
  return value !== undefined && value !== '' ? [value] : [];
};

interface ToggleArgs {
  current: string[];
  rows: readonly { value: string }[];
  index: number;
  /** Value of the clicked row (the row at `index`). */
  optionValue: string;
  /** Row last toggled without shift; shift-click extends from it. */
  anchor: number | null;
  shiftKey: boolean;
}

/**
 * Next multi-select value after clicking row `index`. Shift-click adds the
 * whole range from the anchor (the anchor stays); a plain click toggles the
 * row and becomes the new anchor.
 */
export const toggleMultiValue = ({ current, rows, index, optionValue, anchor, shiftKey }: ToggleArgs) => {
  if (shiftKey && anchor !== null) {
    const rangeValues = rows.slice(Math.min(anchor, index), Math.max(anchor, index) + 1).map((o) => o.value);
    return { next: [...new Set([...current, ...rangeValues])], anchor };
  }
  const next = current.includes(optionValue) ? current.filter((v) => v !== optionValue) : [...current, optionValue];
  return { next, anchor: index };
};
