import type { Knobs } from './knobs';

export type ThemeScheme = 'system' | 'dark' | 'light';

const knobKeysOf = (partial: Partial<Knobs>) =>
  // SAFETY: a Partial<Knobs> only carries keys declared on Knobs.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Object.keys widens to string[]
  Object.keys(partial) as (keyof Knobs)[];

type KnobValue = Knobs[keyof Knobs];

const isStrictlyDifferent = (next: KnobValue, previous: KnobValue) => next !== previous;

/**
 * Merge `partial` over `current`. `differs` decides whether a defined update is a
 * change; the default is `!==`, so pass a deep comparison where equal object
 * updates must be no-ops.
 */
export const mergeKnobChanges = (
  current: Knobs,
  partial: Partial<Knobs>,
  differs: (next: KnobValue, previous: KnobValue) => boolean = isStrictlyDifferent,
) => {
  let hasChanges = false;
  const updated = { ...current };
  for (const key of knobKeysOf(partial)) {
    const newValue = partial[key];
    if (newValue !== undefined && differs(newValue, current[key])) {
      Object.assign(updated, { [key]: newValue });
      hasChanges = true;
    }
  }
  return { updated, hasChanges };
};
