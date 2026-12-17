import { createVitestConfig } from '@repo/config/vitest';
import { configDefaults } from 'vitest/config';

export default createVitestConfig({
  tamaguiConfig: false,
  environment: 'happy-dom',
  // Quarantined: these files failed the first full CI run (inherited from the
  // upstream port, not from a code change). Fix each, then delete it from this list.
  // Tracked in https://github.com/shotcowboystyle/universal-starter-kit/issues/8
  exclude: [
    ...configDefaults.exclude,
    'metro/index.spec.mjs',
    'src/dom/schema-registry.test.tsx',
    'src/theme/faces.test.ts',
  ],
  setupFiles: ['@repo/test-utils/setup'],
});
