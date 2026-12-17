import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { updater } from './index.tauri';

type ProgressEvent =
  | { event: 'Started'; data: { contentLength?: number } }
  | { event: 'Progress'; data: { chunkLength: number } }
  | { event: 'Finished' };

const plugin = vi.hoisted(() => ({ check: vi.fn<() => Promise<object | null>>() }));

vi.mock(import('@tauri-apps/plugin-updater'), () => plugin as never);

/** An update whose download replays `events` through the installer callback. */
const updateEmitting = (events: ProgressEvent[]) => ({
  downloadAndInstall: vi.fn<(onEvent: (event: ProgressEvent) => void) => Promise<void>>(async (onEvent) => {
    for (const event of events) {
      onEvent(event);
    }
    await Promise.resolve();
  }),
});

describe('updater tauri adapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The adapter reports failures with console.error; keep test output clean.
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('checkForUpdates', () => {
    it('maps an available update', async () => {
      plugin.check.mockResolvedValue({ version: '1.2.3', date: '2026-01-01', body: 'notes' });

      await expect(updater.checkForUpdates()).resolves.toStrictEqual({
        version: '1.2.3',
        date: '2026-01-01',
        body: 'notes',
      });
    });

    it('fills a missing date and body', async () => {
      plugin.check.mockResolvedValue({ version: '1.2.3', date: null, body: null });

      const info = await updater.checkForUpdates();

      expect(info?.version).toBe('1.2.3');
      expect(Number.isNaN(Date.parse(info?.date ?? ''))).toBe(false);
      expect(info?.body).toBeUndefined();
    });

    it('returns null when up to date', async () => {
      plugin.check.mockResolvedValue(null);

      await expect(updater.checkForUpdates()).resolves.toBeNull();
    });

    it('returns null and logs when the check fails', async () => {
      plugin.check.mockRejectedValue(new Error('offline'));

      await expect(updater.checkForUpdates()).resolves.toBeNull();
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining('check for updates'), expect.any(Error));
    });
  });

  describe('downloadAndInstall', () => {
    it('returns false when there is nothing to install', async () => {
      plugin.check.mockResolvedValue(null);

      await expect(updater.downloadAndInstall()).resolves.toBe(false);
    });

    it('reports rounded percentages and a final 100', async () => {
      plugin.check.mockResolvedValue(
        updateEmitting([
          { event: 'Started', data: { contentLength: 300 } },
          { event: 'Progress', data: { chunkLength: 100 } },
          { event: 'Progress', data: { chunkLength: 100 } },
          { event: 'Finished' },
        ]),
      );
      const onProgress = vi.fn<(progress: number) => void>();

      await expect(updater.downloadAndInstall(onProgress)).resolves.toBe(true);
      expect(onProgress.mock.calls).toStrictEqual([[33], [67], [100]]);
    });

    it('skips progress reports for an unknown content length and works without a callback', async () => {
      plugin.check.mockResolvedValue(
        updateEmitting([
          { event: 'Started', data: {} },
          { event: 'Progress', data: { chunkLength: 5 } },
          { event: 'Finished' },
        ]),
      );
      const onProgress = vi.fn<(progress: number) => void>();

      await expect(updater.downloadAndInstall(onProgress)).resolves.toBe(true);
      expect(onProgress.mock.calls).toStrictEqual([[100]]);

      plugin.check.mockResolvedValue(
        updateEmitting([{ event: 'Started', data: { contentLength: 10 } }, { event: 'Finished' }]),
      );
      await expect(updater.downloadAndInstall()).resolves.toBe(true);
    });

    it('returns false and logs when the install fails', async () => {
      plugin.check.mockRejectedValue(new Error('signature mismatch'));

      await expect(updater.downloadAndInstall()).resolves.toBe(false);
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining('download and install'), expect.any(Error));
    });
  });

  it('is supported', () => {
    expect(updater.isSupported()).toBe(true);
  });
});
