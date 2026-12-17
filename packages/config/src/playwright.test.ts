import { afterEach, describe, expect, it, vi } from 'vitest';

import { createPlaywrightConfig } from './playwright.ts';

describe(createPlaywrightConfig, () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('applies the local defaults', () => {
    vi.stubEnv('CI', '');
    vi.stubEnv('BASE_URL', '');

    const config = createPlaywrightConfig();

    expect(config).toMatchObject({
      testDir: './tests/e2e',
      retries: 1,
      workers: 1,
      forbidOnly: false,
      use: { baseURL: 'http://localhost:8000', headless: true, trace: 'on-first-retry' },
    });
    expect(config.projects?.map((project) => project.name)).toStrictEqual([
      'chromium',
      'firefox',
      'webkit',
      'Mobile Chrome',
      'Mobile Safari',
    ]);
    expect(config).not.toHaveProperty('webServer');
    expect(config).not.toHaveProperty('globalSetup');
    expect(config).not.toHaveProperty('testIgnore');
  });

  it('retries more and forbids .only in CI, and reads BASE_URL', () => {
    vi.stubEnv('CI', 'true');
    vi.stubEnv('BASE_URL', 'http://localhost:9999');

    expect(createPlaywrightConfig()).toMatchObject({
      retries: 2,
      forbidOnly: true,
      use: { baseURL: 'http://localhost:9999' },
    });
  });

  it('picks projects from the browsers option and merges `use`', () => {
    const config = createPlaywrightConfig({ browsers: ['webkit'], use: { locale: 'de-DE' } });

    expect(config.projects?.map((project) => project.name)).toStrictEqual(['webkit']);
    expect(config.use).toMatchObject({ locale: 'de-DE', headless: true });
  });

  it('lets explicit projects replace the browsers option', () => {
    const projects = [{ name: 'custom' }];

    expect(createPlaywrightConfig({ browsers: ['webkit'], projects }).projects).toStrictEqual(projects);
  });

  it('adds the optional top-level keys only when set', () => {
    const webServer = { command: 'pnpm dev', url: 'http://localhost:3000' };

    expect(createPlaywrightConfig({ webServer, globalSetup: './setup.ts', testIgnore: '**/skip/**' })).toMatchObject({
      webServer,
      globalSetup: './setup.ts',
      testIgnore: '**/skip/**',
    });
    const empty = createPlaywrightConfig({ globalSetup: '', testIgnore: '' });
    expect(empty).not.toHaveProperty('globalSetup');
    expect(empty).not.toHaveProperty('testIgnore');
  });
});
