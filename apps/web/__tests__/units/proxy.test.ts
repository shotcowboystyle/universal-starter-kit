import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

import { routing } from '@/i18n/routing';
import middleware, { config } from '@/proxy';

// Mock next-intl/middleware
vi.mock(import('next-intl/middleware'), () => ({
  default: vi.fn<(routingConfig: typeof routing) => () => { routingConfig: typeof routing }>((routingConfig) =>
    // Return a middleware function that can be tested
    () => ({
      routingConfig,
    }),
  ) as never,
}));

describe('Middleware', () => {
  it('should export default middleware', () => {
    expect(middleware).toBeDefined();
    expect(middleware).toBeTypeOf('function');
  });

  it('should have correct config matcher', () => {
    expect(config.matcher).toBeDefined();
    expect(config.matcher).toStrictEqual(['/((?!api|_next/static|_next/image|favicon.ico).*)']);
  });

  it('should exclude API routes from matcher pattern', () => {
    const [matcher] = config.matcher;
    // Verify that the matcher pattern is designed to exclude API routes
    expect(matcher).toContain('!api');
  });

  it('should exclude _next/static from matcher pattern', () => {
    const [matcher] = config.matcher;
    // Verify that the matcher pattern is designed to exclude _next/static
    expect(matcher).toContain('_next/static');
  });

  it('should use routing config from i18n', () => {
    expect(routing).toBeDefined();
  });

  describe('auth gate', () => {
    const request = (path: string, cookie?: string) =>
      new NextRequest(`http://localhost${path}`, cookie === undefined ? undefined : { headers: { cookie } });

    it.each(['/en/login', '/api/health', '/_next/static/x.js'])('lets the public route %s through to i18n routing', async (path) => {
      const response = await middleware(request(path));

      expect(response).toStrictEqual({ routingConfig: routing });
    });

    it.each(['jwt=abc', 'isAuthenticated=true'])('lets a request with the %s cookie through', async (cookie) => {
      const response = await middleware(request('/en/boards', cookie));

      expect(response).toStrictEqual({ routingConfig: routing });
    });

    it('redirects an anonymous request to the login page of its locale, remembering the path', async () => {
      const response = await middleware(request('/en/boards'));

      expect(response).toBeInstanceOf(Response);
      const location = new URL((response as Response).headers.get('location') ?? '');
      expect(location.pathname).toBe('/en/login');
      expect(location.searchParams.get('callbackUrl')).toBe('/en/boards');
    });

    it('uses the default locale when the path has no known locale prefix', async () => {
      const response = await middleware(request('/boards', 'jwt='));

      const location = new URL((response as Response).headers.get('location') ?? '');
      expect(location.pathname).toBe(`/${routing.defaultLocale}/login`);
      expect(location.searchParams.get('callbackUrl')).toBe('/boards');
    });
  });
});
