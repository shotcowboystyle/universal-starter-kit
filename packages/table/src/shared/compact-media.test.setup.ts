/**
 * Pins Tamagui's `useMedia` to the compact (below-`$sm`) breakpoint for the
 * table specs.
 *
 * Tamagui v2 left `useMedia` on its default state under happy-dom
 * (`sm: false`), and the specs are written against that compact layout
 * (cards, stacked bulk bar, mobile pagination). v3 syncs to the real
 * `matchMedia` at init, and happy-dom's 1024px viewport flips every
 * min-width key on. Specs that need the wide layout mock `sm: true` locally
 * (a later `vi.mock('tamagui')` registration wins).
 */
import type { useMedia } from 'tamagui';
import { vi } from 'vitest';

// oxlint-disable-next-line anti-slop/no-module-mocking -- test env shim: restores the v2 compact media state the specs assume
vi.mock('tamagui', async (importOriginal) => {
  const actual = await importOriginal<{ useMedia: typeof useMedia }>();
  const compact = { sm: false, md: false, lg: false, xl: false, xxl: false };
  return {
    ...actual,
    useMedia: (...args: Parameters<typeof actual.useMedia>) => ({ ...actual.useMedia(...args), ...compact }),
  };
});
