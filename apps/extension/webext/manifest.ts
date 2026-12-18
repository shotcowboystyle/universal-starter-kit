import type { Manifest } from 'webextension-polyfill';

import type { WebextTarget } from './env';

interface ManifestOptions {
  target: WebextTarget;
  version: string;
  description?: string;
  apiUrl: string;
  isDev: boolean;
  port: number;
}

const ICON = './assets/icon-512.png';
const BACKGROUND_ENTRY = './dist/background/index.mjs';
const GECKO_ID = 'quick-capture@universal-starter-kit';

/** MV3 manifest. Branches on the build target, not on runtime platform flags
 *  (those read browser globals and are always false in node). */
export const createManifest = ({ target, version, description, apiUrl, isDev, port }: ManifestOptions) => {
  const devServer = `http://localhost:${port}`;
  const manifest: Manifest.WebExtensionManifest = {
    manifest_version: 3,
    name: 'Quick Capture',
    version,
    description,
    action: { default_icon: ICON, default_popup: './dist/views/popup/index.html' },
    background:
      target === 'firefox' ? { scripts: [BACKGROUND_ENTRY], type: 'module' } : { service_worker: BACKGROUND_ENTRY },
    icons: { 16: ICON, 48: ICON, 128: ICON },
    permissions: ['storage'],
    host_permissions: [`${new URL(apiUrl).origin}/*`],
    content_security_policy: {
      extension_pages: isDev
        ? `script-src 'self' ${devServer}; connect-src 'self' ${apiUrl} ws://localhost:${port} ${devServer}; object-src 'self'`
        : `script-src 'self'; connect-src 'self' ${apiUrl}; object-src 'self'`,
    },
  };
  if (target === 'firefox') {
    manifest.browser_specific_settings = { gecko: { id: GECKO_ID, strict_min_version: '115.0' } };
  }
  return manifest;
};
