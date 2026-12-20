import SegmentedControl from '@react-native-segmented-control/segmented-control';
import { Text, View, useTheme } from '@tamagui/core';
import { selectionAsync } from 'expo-haptics';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useColorScheme, ScrollView, Pressable } from 'react-native';

import { useAuth } from '@/hooks/use-auth';
import { i18n } from '@/lib/i18n';
import { saveLanguagePreference } from '@/lib/language';
import { applyThemePreference, loadThemePreference, saveThemePreference } from '@/lib/theme';
import type { ThemePreference } from '@/lib/theme';
import { userDisplayName, userInitial } from '@/lib/user-display';

const THEME_OPTIONS: ThemePreference[] = ['light', 'dark', 'system'];
const LANGUAGE_CODES = ['en', 'de'] as const;
const LANGUAGE_LABELS = ['English', 'Deutsch'];

type AuthUser = ReturnType<typeof useAuth>['user'];

const AccountCard = ({ user, onLogout }: { user: AuthUser; onLogout: () => void }) => {
  const { t } = useTranslation();
  return (
    <View gap={12}>
      <View
        gap={16}
        borderRadius={12}
        backgroundColor="card"
        padding={16}
        style={{ borderCurve: 'continuous' }}>
        {/* User Info Row */}
        <View
          flexDirection="row"
          alignItems="center"
          gap={12}>
          <View
            height={48}
            width={48}
            alignItems="center"
            justifyContent="center"
            borderRadius={9999}
            backgroundColor="primary">
            <Text
              fontSize={18}
              fontWeight="700"
              color="primaryForeground">
              {userInitial(user)}
            </Text>
          </View>
          <View flex={1}>
            <Text
              userSelect="text"
              fontSize={16}
              fontWeight="600"
              color="color">
              {userDisplayName(user)}
            </Text>
            <Text
              userSelect="text"
              fontSize={14}
              color="mutedForeground">
              {user?.email}
            </Text>
          </View>
        </View>

        {/* Divider */}
        <View
          height={1}
          backgroundColor="border-color"
        />

        {/* Logout Button */}
        <Pressable
          onPress={onLogout}
          style={{ alignItems: 'center', borderRadius: 8, paddingVertical: 10 }}>
          <Text
            fontSize={16}
            fontWeight="500"
            color="destructive">
            {t('user.logOut')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
};

interface SegmentedSectionProps {
  title: string;
  values: string[];
  selectedIndex: number;
  isDark: boolean;
  onSelect: (index: number) => void;
}

const SegmentedSection = ({ title, values, selectedIndex, isDark, onSelect }: SegmentedSectionProps) => (
  <View gap={12}>
    <Text
      fontSize={12}
      fontWeight="600"
      letterSpacing={0.8}
      color="mutedForeground"
      textTransform="uppercase">
      {title}
    </Text>
    <View
      gap={12}
      borderRadius={12}
      backgroundColor="card"
      padding={16}
      style={{ borderCurve: 'continuous' }}>
      <SegmentedControl
        values={values}
        selectedIndex={selectedIndex}
        onChange={(event) => {
          onSelect(event.nativeEvent.selectedSegmentIndex);
        }}
        appearance={isDark ? 'dark' : 'light'}
      />
    </View>
  </View>
);

const SettingsScreen = () => {
  const { t } = useTranslation();
  const theme = useTheme();
  const colorScheme = useColorScheme();
  const { logout, user } = useAuth();

  const [themeIndex, setThemeIndex] = useState(2);
  const [langIndex, setLangIndex] = useState(i18n.language === 'de' ? 1 : 0);

  useEffect(() => {
    const restoreTheme = async () => {
      setThemeIndex(THEME_OPTIONS.indexOf(await loadThemePreference()));
    };
    void restoreTheme();
  }, []);

  const handleThemeChange = useCallback((index: number) => {
    const pref = THEME_OPTIONS[index];
    setThemeIndex(index);
    applyThemePreference(pref);
    void saveThemePreference(pref);
    if (process.env.EXPO_OS === 'ios') {
      void selectionAsync();
    }
  }, []);

  const handleLanguageChange = useCallback((index: number) => {
    const lang = LANGUAGE_CODES[index];
    setLangIndex(index);
    void i18n.changeLanguage(lang);
    void saveLanguagePreference(lang);
    if (process.env.EXPO_OS === 'ios') {
      void selectionAsync();
    }
  }, []);

  const themeLabels = [t('theme.light'), t('theme.dark'), t('theme.system')];
  const isDark = colorScheme === 'dark';

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.background.val }}
      contentContainerStyle={{ padding: 16, gap: 32 }}
      contentInsetAdjustmentBehavior="automatic">
      <AccountCard
        user={user}
        onLogout={() => {
          void logout();
        }}
      />
      <SegmentedSection
        title={t('settings.language', { defaultValue: 'Language' })}
        values={LANGUAGE_LABELS}
        selectedIndex={langIndex}
        isDark={isDark}
        onSelect={handleLanguageChange}
      />
      <SegmentedSection
        title={t('theme.toggleTheme')}
        values={themeLabels}
        selectedIndex={themeIndex}
        isDark={isDark}
        onSelect={handleThemeChange}
      />
    </ScrollView>
  );
};

export default SettingsScreen;
