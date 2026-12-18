import { createAuthStore } from '@repo/store';
import type { StorageAdapter } from '@repo/store';
import browser from 'webextension-polyfill';
import { z } from 'zod';

const storedValue = z.string().nullish();

/** `browser.storage.local` as a zustand StorageAdapter — the only
 *  platform-specific piece; web passes localStorage, mobile AsyncStorage. */
const extensionStorage: StorageAdapter = {
  getItem: async (name) => {
    const stored = await browser.storage.local.get(name);
    return storedValue.parse(stored[name]) ?? null;
  },
  setItem: async (name, value) => {
    await browser.storage.local.set({ [name]: value });
  },
  removeItem: async (name) => {
    await browser.storage.local.remove(name);
  },
};

export const useAuthStore = createAuthStore(extensionStorage);
