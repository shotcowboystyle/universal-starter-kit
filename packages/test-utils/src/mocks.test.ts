import { describe, expect, it } from 'vitest';

import { createMockKeycloakContext } from './mocks';

describe(createMockKeycloakContext, () => {
  it('is unauthenticated with no session data by default', async () => {
    const ctx = createMockKeycloakContext();

    const { authenticated, ...session } = ctx;
    const present = Object.entries({
      token: session.token,
      tokenParsed: session.tokenParsed,
      idToken: session.idToken,
      refreshToken: session.refreshToken,
      realmAccess: session.realmAccess,
      subject: session.subject,
      email: session.email,
      username: session.username,
    }).filter(([, value]) => value !== undefined);

    expect(authenticated).toBe(false);
    expect(present).toStrictEqual([]);
    await expect(ctx.login()).resolves.toBeUndefined();
    await expect(ctx.logout()).resolves.toBeUndefined();
    expect(ctx.hasResourceRole('admin', 'app')).toBe(false);
  });

  it('ignores token and user options while unauthenticated', () => {
    const ctx = createMockKeycloakContext({ token: 'abc', user: { email: 'a@b.c' }, roles: ['x'] });

    expect(ctx.token).toBeUndefined();
    expect(ctx.email).toBeUndefined();
    expect(ctx.hasRealmRole('x')).toBe(true);
  });

  it('fills a complete default session when authenticated', () => {
    const ctx = createMockKeycloakContext({ authenticated: true });

    expect(ctx).toMatchObject({
      authenticated: true,
      token: 'mock-jwt-token',
      idToken: 'mock-id-token-mock-user-id',
      refreshToken: 'mock-refresh-token-mock-user-id',
      realmAccess: { roles: [] },
      subject: 'mock-user-id',
      email: 'test@example.com',
      username: 'test@example.com',
      tokenParsed: {
        email: 'test@example.com',
        name: 'Test User',
        preferred_username: 'test@example.com',
        sub: 'mock-user-id',
        realm_access: { roles: [] },
      },
    });
  });

  it('uses the supplied token, user and roles', () => {
    const ctx = createMockKeycloakContext({
      authenticated: true,
      token: 'custom',
      roles: ['System Manager'],
      user: { email: 'admin@test.com', name: 'Admin', sub: 'u-1' },
    });

    expect(ctx.token).toBe('custom');
    expect(ctx.subject).toBe('u-1');
    expect(ctx.idToken).toBe('mock-id-token-u-1');
    expect(ctx.tokenParsed).toStrictEqual({
      email: 'admin@test.com',
      name: 'Admin',
      preferred_username: 'admin@test.com',
      sub: 'u-1',
      realm_access: { roles: ['System Manager'] },
    });
    expect(ctx.hasRealmRole('System Manager')).toBe(true);
    expect(ctx.hasRealmRole('Other')).toBe(false);
  });

  it('treats empty user fields as missing', () => {
    const ctx = createMockKeycloakContext({ authenticated: true, user: { email: '', name: '', sub: '' } });

    expect(ctx.subject).toBe('mock-user-id');
    expect(ctx.email).toBe('test@example.com');
    expect(ctx.tokenParsed?.name).toBe('Test User');
  });
});
