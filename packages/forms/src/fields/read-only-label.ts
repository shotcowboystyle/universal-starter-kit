import type { SelectionValue } from '../shared/multi-value';

interface LabeledOption {
  value: string;
  label: string;
}

interface ReadOnlyInput {
  value?: SelectionValue;
  multiple?: boolean;
  options: LabeledOption[];
  valueLabel?: string;
}

const labelOf = (options: LabeledOption[], value: string): string | undefined =>
  options.find((option) => option.value === value)?.label;

/** The text a read-only select or combobox shows: the chosen label(s), a `valueLabel` fallback for an unlisted value, or a dash. */
export const readOnlyLabel = ({ value, multiple, options, valueLabel }: ReadOnlyInput): string => {
  if (multiple && Array.isArray(value)) {
    return value.map((v) => labelOf(options, v) ?? v).join(', ') || '-';
  }
  const single = Array.isArray(value) ? undefined : value;
  if (single === undefined) {
    return '-';
  }
  return labelOf(options, single) ?? (single === '' ? '-' : (valueLabel ?? single));
};
