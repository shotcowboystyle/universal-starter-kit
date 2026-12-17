import { describe, expect, it } from 'vitest';

import { boundsFor, withTimeOf } from './os-date-time-merge';

describe(withTimeOf, () => {
  it('keeps the date of the first argument and the time of the second', () => {
    const merged = withTimeOf(new Date(2024, 1, 29, 3, 4, 5), new Date(2030, 5, 6, 17, 45, 59, 999));
    expect(merged).toStrictEqual(new Date(2024, 1, 29, 17, 45, 59, 0));
  });
});

describe(boundsFor, () => {
  const min = new Date(2024, 0, 1);
  const max = new Date(2024, 11, 31);

  it('passes the bounds through for date and datetime pickers', () => {
    expect(boundsFor('date', min, max)).toStrictEqual({ minimumDate: min, maximumDate: max });
    expect(boundsFor('datetime', min, max)).toStrictEqual({ minimumDate: min, maximumDate: max });
  });

  it('drops the bounds for a time-only picker', () => {
    expect(boundsFor('time', min, max)).toStrictEqual({});
  });
});
