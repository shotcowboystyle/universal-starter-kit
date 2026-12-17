import { describe, expect, it } from 'vitest';

import { authRedirectTarget } from '@/lib/auth-redirect';

describe(authRedirectTarget, () => {
  it.each([
    { hasSession: false, inAuthGroup: false, target: '/(auth)/login' },
    { hasSession: true, inAuthGroup: true, target: '/(tabs)' },
    { hasSession: false, inAuthGroup: true, target: null },
    { hasSession: true, inAuthGroup: false, target: null },
  ])('hasSession=$hasSession inAuthGroup=$inAuthGroup -> $target', ({ target, ...state }) => {
    expect(authRedirectTarget(state)).toBe(target);
  });
});
