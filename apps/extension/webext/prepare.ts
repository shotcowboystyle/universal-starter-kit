// Stage the loadable extension (manifest + icons + dev HMR scaffolding).
import { runWebextPrepare } from '@repo/vite-plugin-webext';

import packageJson from '../package.json' with { type: 'json' };

import { apiUrl, isDev, port, stagingDir, target } from './env.ts';
import { createManifest } from './manifest.ts';

const getManifest = () =>
  createManifest({
    target,
    version: packageJson.version,
    description: packageJson.description,
    apiUrl,
    isDev,
    port,
  });

await runWebextPrepare({ targetDir: import.meta.dirname, stagingDir, getManifest, isDev, port, watch: isDev });
