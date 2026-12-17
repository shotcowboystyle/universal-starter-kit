import { describe, expect, it } from 'vitest';

import { mapGeolocationError } from './geo-locate';

describe(mapGeolocationError, () => {
  it('maps the three W3C codes to their messages', () => {
    expect(mapGeolocationError({ code: 1 })).toContain('permission denied');
    expect(mapGeolocationError({ code: 2 })).toContain('unavailable');
    expect(mapGeolocationError({ code: 3 })).toContain('timed out');
  });

  it('falls back to the error message, then to a generic line', () => {
    expect(mapGeolocationError({ code: 99, message: 'boom' })).toBe('boom');
    expect(mapGeolocationError({ message: '' })).toBe('Failed to get location');
  });
});
