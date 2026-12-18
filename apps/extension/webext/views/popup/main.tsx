import '../../tamagui.css';

import { ThemeProvider } from '@repo/theme';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import browser from 'webextension-polyfill';

import { useAuthStore } from '../../lib/auth';
import { themeConfig } from '../../tamagui.config';

import { Popup } from './Popup';

const queryClient = new QueryClient();
const prefersDark = globalThis.matchMedia('(prefers-color-scheme: dark)').matches;

// browser.storage is async: restore the session before first paint so the
// popup never flashes the sign-in form for a signed-in user.
await useAuthStore.persist.rehydrate();
await browser.action.setBadgeText({ text: '' });

const container = document.querySelector('#app');
if (container === null) {
  throw new Error('Popup mount point #app missing from index.html');
}

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider
        config={{ tamagui: themeConfig.tamagui }}
        systemTheme={prefersDark ? 'dark' : 'light'}>
        <Popup />
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
);
