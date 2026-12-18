// Build-time settings (read in node by the vite configs and prepare.ts).
import path from 'node:path';

export type WebextTarget = 'chrome' | 'firefox';

export const isDev = process.env.NODE_ENV !== 'production';
export const port = Number(process.env.PORT) || 3303;
export const target: WebextTarget = process.env.WEBEXT_TARGET === 'firefox' ? 'firefox' : 'chrome';
export const apiUrl = process.env.VITE_API_URL ?? 'http://localhost:3001';
/** Loadable unpacked extension: dist/chrome or dist/firefox. */
export const stagingDir = path.resolve(import.meta.dirname, '../dist', target);
