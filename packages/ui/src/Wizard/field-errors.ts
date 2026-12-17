import type { ErrorSummaryItem } from '@repo/forms';

/** The slice of a form library the wizard validates against; every method is optional. */
interface ValidatingForm {
  // oxlint-disable-next-line anti-slop/no-unknown-returns -- the wizard drives any form library; field values have no schema at this layer
  validateField?: (name: string, cause?: string) => unknown;
  getFieldMeta?: (name: string) => { errors?: unknown[] } | undefined;
}

/** A validator's error as display text, or undefined when the field is valid. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- validator results have no schema; only strings are messages
const fieldErrorMessage = (fromMeta: unknown, validated: unknown): string | undefined => {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- validateField may resolve to an error string or anything else; only a string is a message
  const raw = fromMeta ?? (typeof validated === 'string' ? validated : undefined);
  if (raw == null || raw === false || raw === '') {
    return undefined;
  }
  // oxlint-disable-next-line typescript/no-base-to-string, anti-slop/no-runtime-typeof -- raw is a validator error of unknown shape; strings pass through, String() is the established fallback
  return typeof raw === 'string' ? raw : String(raw);
};

/** Validates `names` in order and returns one summary item per failing field. */
export const collectErrors = async (
  form: ValidatingForm | undefined,
  names: readonly string[],
  fieldLabels: Record<string, string> | undefined,
): Promise<ErrorSummaryItem[]> => {
  const items: ErrorSummaryItem[] = [];
  for (const name of names) {
    // oxlint-disable-next-line eslint/no-await-in-loop, react-doctor/async-await-in-loop -- validators run sequentially so error order and form-side effects stay deterministic
    const validated = await Promise.resolve(form?.validateField?.(name, 'submit'));
    const error = fieldErrorMessage(form?.getFieldMeta?.(name)?.errors?.[0], validated);
    if (error !== undefined) {
      items.push({ name, id: name, error, label: fieldLabels?.[name] });
    }
  }
  return items;
};
