import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { 'import.meta.env.VITE_API_URL': JSON.stringify('http://api.test') },
  test: {
    environment: 'node',
    include: ['webext/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json'],
      include: ['webext/**/*.{ts,tsx}'],
      exclude: ['**/*.d.ts', '**/*.test.ts'],
    },
  },
});
