// Unpacked (dev) extension IDs are random per install, so any extension
// origin is allowed outside production. Production only trusts the published
// extension's origin, set explicitly via EXTENSION_ORIGIN.
const DEV_EXTENSION_ORIGIN = /^(?:chrome|moz)-extension:\/\/[a-z0-9-]+$/u;

export const allowedCorsOrigins = (env: NodeJS.ProcessEnv = process.env): (string | RegExp)[] =>
  [
    // Production frontend URL from environment variables (undefined/empty values are filtered out below)
    env.NEXT_PUBLIC_WEB_URL,
    // Explicit production frontend URL as fallback
    'https://turborepo-starter-kit-web.vercel.app',
    // Regex for Vercel preview URLs for this project
    /^https:\/\/turborepo-starter-kit-web-.*\.vercel\.app$/u,
    // Local development
    'http://localhost:3000',
    // Mobile development (Expo)
    'http://localhost:8081',
    'http://localhost:19006',
    // Browser extension (apps/extension)
    env.EXTENSION_ORIGIN,
    env.NODE_ENV === 'production' ? undefined : DEV_EXTENSION_ORIGIN,
  ].filter((o): o is string | RegExp => o !== undefined && o !== '');
