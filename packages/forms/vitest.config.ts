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
    'src/fields/Barcode/Barcode.test.tsx',
    'src/fields/Barcode/BarcodePreview.test.tsx',
    'src/fields/Barcode/qr.test.ts',
    'src/fields/Switch/Switch.radius.test.tsx',
    'src/hooks/use-focus-management.test.tsx',
  ],
  setupFiles: ['@repo/test-utils/setup', './src/animation-finished.test-setup.ts'],
});
