import { createVitestConfig } from '@repo/config/vitest';

export default createVitestConfig({
  tamaguiConfig: false,
  environment: 'happy-dom',
  setupFiles: ['@repo/test-utils/setup', './src/shared/compact-media.test.setup.ts'],
  // Rich-text cells pull in @tiptap/react; loaded natively it binds its nested
  // react-dom 18 copy. Inlined, the shared React aliases pin it to the root copy.
  inlineDeps: ['@tiptap/react'],
});
