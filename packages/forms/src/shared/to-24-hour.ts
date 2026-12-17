/** Converts a 12-hour clock reading (1-12 plus AM/PM) to its 24-hour value (0-23). */
export const to24Hour = (displayH: number, period: 'AM' | 'PM'): number => {
  const wrapped = ((displayH - 1) % 12) + 1;
  if (period === 'AM') {
    return wrapped === 12 ? 0 : wrapped;
  }
  return wrapped === 12 ? 12 : wrapped + 12;
};
