/** `current` with `optionValue` removed when present, appended otherwise. */
export const toggleValue = (current: string[], optionValue: string): string[] =>
  current.includes(optionValue) ? current.filter((v) => v !== optionValue) : [...current, optionValue];
