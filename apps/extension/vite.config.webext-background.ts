// Background build: MV3 service worker (chromium) / background script (firefox).
import path from 'node:path';

import { createWebextBackgroundConfig } from '@repo/vite-plugin-webext';
import { defineConfig } from 'vite';

import packageJson from './package.json' with { type: 'json' };
import { isDev, port, stagingDir } from './webext/env.ts';

export default defineConfig(
  createWebextBackgroundConfig({
    targetDir: path.resolve(import.meta.dirname, 'webext'),
    stagingDir,
    tamaguiConfig: path.resolve(import.meta.dirname, 'webext/tamagui.config.ts'),
    packageInfo: packageJson,
    isDev,
    port,
  }),
);
