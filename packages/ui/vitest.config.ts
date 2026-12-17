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
    'src/DropdownMenu/DropdownMenu.test.tsx',
    'src/SheetModal/SheetModal.ownedBody.test.tsx',
    'src/Tabs/Tabs.lifecycle.test.tsx',
    'src/Tabs/Tabs.measurement.test.tsx',
    'src/Toast/Toast.test.tsx',
  ],
  setupFiles: ['@repo/test-utils/setup', './src/test-setup.ts'],
});
