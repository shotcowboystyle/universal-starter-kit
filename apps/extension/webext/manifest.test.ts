import { describe, expect, it } from 'vitest';

import { createManifest } from './manifest';

const base = { version: '1.2.3', apiUrl: 'http://localhost:3001', isDev: false, port: 3303 };

describe(createManifest, () => {
  it('uses a service worker and no gecko settings for chrome', () => {
    const manifest = createManifest({ ...base, target: 'chrome' });
    expect(manifest.background).toStrictEqual({ service_worker: './dist/background/index.mjs' });
    expect(manifest.browser_specific_settings).toBeUndefined();
  });

  it('uses a module background script and a gecko id for firefox', () => {
    const manifest = createManifest({ ...base, target: 'firefox' });
    expect(manifest.background).toStrictEqual({ scripts: ['./dist/background/index.mjs'], type: 'module' });
    expect(manifest.browser_specific_settings?.gecko?.id).toBeTruthy();
  });

  it('grants host access to the API origin only', () => {
    const manifest = createManifest({ ...base, target: 'chrome', apiUrl: 'https://api.example.com/v1' });
    expect(manifest.host_permissions).toStrictEqual(['https://api.example.com/*']);
  });
});
