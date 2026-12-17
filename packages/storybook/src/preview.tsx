import { createI18nConfig, defaultLocale, locales, messages } from '@repo/i18n';
import { ThemeProvider, createDefaultThemeConfig } from '@repo/theme';
import type { ThemeConfig } from '@repo/theme';
import i18n from 'i18next';
import type { ReactNode } from 'react';
import { initReactI18next } from 'react-i18next';

import { createPreview } from './CreatePreview';

const themeConfig = createDefaultThemeConfig();

// oxlint-disable-next-line import/no-named-as-default-member -- i18next's named `use` trips rules-of-hooks, so the instance method is used
void i18n.use(initReactI18next).init({
  ...createI18nConfig({
    languages: locales,
    namespaces: ['translation'],
    defaultLanguage: defaultLocale,
    defaultNamespace: 'translation',
    resources: Object.fromEntries(locales.map((locale) => [locale, { translation: messages[locale] }])),
  }),
  lng: defaultLocale,
});

const AppProvider = ({
  themeConfig: activeThemeConfig = themeConfig,
  systemTheme,
  children,
}: {
  themeConfig?: ThemeConfig;
  systemTheme?: 'light' | 'dark';
  children?: ReactNode;
}) => (
  <ThemeProvider
    config={{ tamagui: activeThemeConfig.tamagui }}
    systemTheme={systemTheme}>
    {children}
  </ThemeProvider>
);

export default createPreview({
  themeConfig,
  i18n: { instance: i18n, languages: locales, defaultLanguage: defaultLocale },
  AppProvider,
});
