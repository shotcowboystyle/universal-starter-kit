/** `day`'s calendar date combined with `time`'s wall-clock time (seconds kept, milliseconds dropped). */
export const withTimeOf = (day: Date, time: Date): Date =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes(), time.getSeconds());

/** Min/max bounds apply to calendar dates only; a time-only picker has none. */
export const boundsFor = (
  mode: 'date' | 'time' | 'datetime',
  minDate: Date | undefined,
  maxDate: Date | undefined,
): { minimumDate?: Date; maximumDate?: Date } =>
  mode === 'time' ? {} : { minimumDate: minDate, maximumDate: maxDate };
