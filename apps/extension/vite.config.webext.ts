// Extension pages build (popup). Shared machinery — workspace aliases,
// Tamagui wiring, MV3 staging layout — lives in @repo/vite-plugin-webext.
import path from 'node:path';

import { createWebextViewsConfig } from '@repo/vite-plugin-webext';
import { defineConfig } from 'vite';

import packageJson from './package.json' with { type: 'json' };
import { apiUrl, isDev, port, stagingDir } from './webext/env.ts';

export default defineConfig(
  async () =>
    await createWebextViewsConfig({
      targetDir: path.resolve(import.meta.dirname, 'webext'),
      stagingDir,
      tamaguiConfig: path.resolve(import.meta.dirname, 'webext/tamagui.config.ts'),
      packageInfo: packageJson,
      isDev,
      port,
      define: { 'import.meta.env.VITE_API_URL': JSON.stringify(apiUrl) },
    }),
);
