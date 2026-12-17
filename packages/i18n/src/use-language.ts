import i18n, { changeLanguage as changeI18nLanguage } from 'i18next';
import { useCallback, useEffect, useState } from 'react';

import { getPersistedLanguage, persistLanguage } from './locale-persistence';

const nonEmpty = (value: string | null | undefined): string | undefined =>
  value !== null && value !== undefined && value !== '' ? value : undefined;

// Restore persisted language preference before falling back to i18next default
const initialLanguage = (): string => nonEmpty(getPersistedLanguage()) ?? nonEmpty(i18n.language) ?? 'en';

export const useLanguage = (): [string, (locale: string) => void] => {
  const [language, setLanguage] = useState(initialLanguage);

  useEffect(() => {
    // Sync i18next to persisted language on mount if they differ
    const persisted = nonEmpty(getPersistedLanguage());
    if (persisted !== undefined && persisted !== i18n.language) {
      void changeI18nLanguage(persisted);
    }
    i18n.on('languageChanged', setLanguage);
    return () => {
      i18n.off('languageChanged', setLanguage);
    };
  }, []);

  const changeLanguage = useCallback((lang: string) => {
    persistLanguage(lang);
    void changeI18nLanguage(lang);
  }, []);

  return [language, changeLanguage];
};
