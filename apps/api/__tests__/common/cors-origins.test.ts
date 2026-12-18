import { describe, expect, it } from 'vitest';

import { allowedCorsOrigins } from '../../src/common/cors-origins';

const isAllowed = (origin: string, env: NodeJS.ProcessEnv) =>
  allowedCorsOrigins(env).some((o) => (o instanceof RegExp ? o.test(origin) : o === origin));

const CHROME_ORIGIN = `chrome-extension://${'a'.repeat(32)}`;
const FIREFOX_ORIGIN = 'moz-extension://3f1c2a9e-1b2c-4d5e-8f90-123456789abc';

describe(allowedCorsOrigins, () => {
  it('allows any unpacked extension origin outside production', () => {
    expect(isAllowed(CHROME_ORIGIN, { NODE_ENV: 'development' })).toBe(true);
    expect(isAllowed(FIREFOX_ORIGIN, { NODE_ENV: 'development' })).toBe(true);
  });

  it('only allows the configured extension origin in production', () => {
    const env = { NODE_ENV: 'production', EXTENSION_ORIGIN: CHROME_ORIGIN };
    expect(isAllowed(CHROME_ORIGIN, env)).toBe(true);
    expect(isAllowed(FIREFOX_ORIGIN, env)).toBe(false);
  });

  it('rejects extension-like origins with trailing paths', () => {
    expect(isAllowed(`${CHROME_ORIGIN}.evil.com`, { NODE_ENV: 'development' })).toBe(false);
  });
});
