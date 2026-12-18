/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Injected by vite.config.webext.ts from webext/env.ts. */
  readonly VITE_API_URL: string;
}
