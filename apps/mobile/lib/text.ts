/** True for a string with at least one character (route params and API fields may be undefined or empty). */
export const isNonEmpty = (value: string | undefined | null): value is string => value !== undefined && value !== null && value !== '';

/** The API stores a cleared text field as null rather than an empty string. */
export const emptyToNull = (value: string) => (value === '' ? null : value);
