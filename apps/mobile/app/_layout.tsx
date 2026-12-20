import '@/lib/i18n';

import { DarkTheme, ThemeProvider } from '@react-navigation/native';
import { TamaguiProvider, View } from '@tamagui/core';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useAuth } from '@/hooks/use-auth';
import { authRedirectTarget } from '@/lib/auth-redirect';
import { queryClient } from '@/lib/query-client';
import { tamaguiConfig } from '@/lib/tamagui/tamagui.config';
import { applyThemePreference, loadThemePreference } from '@/lib/theme';

export { ErrorBoundary } from 'expo-router';

const RootLayoutNav = () => {
  const segments = useSegments();
  const router = useRouter();
  const { session, isLoading } = useAuth();
  const [isNavigationReady, setIsNavigationReady] = useState(false);

  useEffect(() => {
    // oxlint-disable-next-line react-doctor/no-initialize-state, react/set-state-in-effect -- readiness flag must flip only after first commit
    setIsNavigationReady(true);
  }, []);

  // Restore persisted theme preference on mount
  useEffect(() => {
    const restoreTheme = async () => {
      applyThemePreference(await loadThemePreference());
    };
    void restoreTheme();
  }, []);

  // oxlint-disable-next-line react-doctor/no-effect-chain -- depends on readiness flag set above
  useEffect(() => {
    if (isLoading || !isNavigationReady) {
      return;
    }

    const target = authRedirectTarget({ hasSession: Boolean(session), inAuthGroup: segments[0] === '(auth)' });
    if (target !== null) {
      router.replace(target);
    }
  }, [session, segments, isLoading, isNavigationReady, router]);

  if (isLoading || !isNavigationReady) {
    return (
      <View
        flex={1}
        alignItems="center"
        justifyContent="center"
        backgroundColor="background">
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <ThemeProvider value={DarkTheme}>
      <Stack>
        <Stack.Screen
          name="(tabs)"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="(auth)"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="boards"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="tasks"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="projects"
          options={{ headerShown: false }}
        />
      </Stack>
      {/* oxlint-disable-next-line react/style-prop-object -- expo-status-bar style is a string union */}
      <StatusBar style="light" />
    </ThemeProvider>
  );
};

const RootLayout = () => {
  const colorScheme = useColorScheme();

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <TamaguiProvider
          config={tamaguiConfig}
          defaultTheme={colorScheme ?? 'dark'}>
          <QueryClientProvider client={queryClient}>
            <RootLayoutNav />
          </QueryClientProvider>
        </TamaguiProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
};

export default RootLayout;
