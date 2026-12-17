import { defineConfig } from 'vitest/config';

// Plain config: @repo/config's createVitestConfig loads this package's own setup, which is not under test here.
export default defineConfig({ test: { environment: 'node' } });
