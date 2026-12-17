import { createVitestConfig } from '@repo/config/vitest';

export default createVitestConfig({
  tamaguiConfig: false,
  environment: 'happy-dom',
  setupFiles: ['@repo/test-utils/setup'],
  // Loaded natively, @tiptap/react binds its nested react-dom 18 copy
  // (ReactCurrentDispatcher crash). Inlined, the shared React aliases pin it to the root copy.
  inlineDeps: ['@tiptap/react'],
});
