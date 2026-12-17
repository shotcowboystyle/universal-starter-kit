/** Numeric-looking size control values become px numbers; size tokens pass through. */
export const parseSize = (size: number | string | undefined) =>
  size !== undefined && /^\d+$/u.test(String(size)) ? Number(size) : size;
