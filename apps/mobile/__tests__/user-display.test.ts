import { describe, expect, it } from 'vitest';

import { userDisplayName, userInitial } from '@/lib/user-display';

describe(userInitial, () => {
  it('upper-cases the first letter of the email', () => {
    expect(userInitial({ email: 'ada@example.com' })).toBe('A');
  });

  it.each([null, undefined, {}, { email: '' }, { email: null }])('falls back to ? for %j', (user) => {
    expect(userInitial(user)).toBe('?');
  });
});

describe(userDisplayName, () => {
  it('prefers the name', () => {
    expect(userDisplayName({ name: 'Ada Lovelace', email: 'ada@example.com' })).toBe('Ada Lovelace');
  });

  it('falls back to the email local part', () => {
    expect(userDisplayName({ email: 'ada@example.com' })).toBe('ada');
    expect(userDisplayName({ name: null, email: 'grace@example.com' })).toBe('grace');
  });

  it('is undefined without a user', () => {
    expect(userDisplayName(null)).toBeUndefined();
    expect(userDisplayName({})).toBeUndefined();
  });
});
