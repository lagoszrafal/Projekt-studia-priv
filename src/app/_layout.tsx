import { Stack } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { DATABASE_NAME } from '@/database/schema';
import { initializeDatabaseCipher, preAuthThemeService } from '@/services/container';
import { ThemeProvider, type ThemePreference } from '@/theme/theme';
import { useSettingsStore } from '@/store/settingsStore';
import { AutoLockController } from '@/security/AutoLockController';
import { ScreenSecurityGate } from '@/security/ScreenSecurityGate';
import { UserSettingsBootstrap } from '@/security/UserSettingsBootstrap';
import { loadPasswordSetFromAsset } from '@/security/PasswordList';
import { Screen, VaultlyButton } from '@/components/ui';
import { useTheme } from '@/theme/theme';

void SplashScreen.preventAutoHideAsync().catch((error: unknown) => {
  console.error('Nie udało się utrzymać ekranu startowego.', error);
});

async function hideSplashScreen() {
  try {
    await SplashScreen.hideAsync();
  } catch (error) {
    console.error('Nie udało się ukryć ekranu startowego.', error);
  }
}

function PasswordListBootstrap({ children }: PropsWithChildren) {
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const { colors, spacing, typography } = useTheme();

  useEffect(() => {
    let active = true;

    void (async () => {
      try {
        const loaded = await loadPasswordSetFromAsset();
        if (!loaded) throw new Error('Nie udało się załadować listy haseł.');
        if (!active) return;

        await hideSplashScreen();
        if (active) setReady(true);
      } catch (reason) {
        if (!active) return;
        await hideSplashScreen();
        if (active) {
          setError(reason instanceof Error ? reason.message : 'Nieznany błąd listy haseł.');
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [attempt]);

  if (ready) return children;
  if (!error) return null;

  return (
    <Screen contentStyle={{ justifyContent: 'center', gap: spacing.md }}>
      <View style={{ gap: spacing.sm }}>
        <Text style={[typography.heading, { color: colors.textPrimary }]}>
          Nie można załadować listy haseł
        </Text>
        <Text accessibilityRole="alert" style={[typography.body, { color: colors.textSecondary }]}>
          {error}
        </Text>
      </View>
      <VaultlyButton
        label="Spróbuj ponownie"
        onPress={() => {
          setError(null);
          setAttempt((value) => value + 1);
        }}
      />
    </Screen>
  );
}

export default function RootLayout() {
  const [preference, setPreference] = useState<ThemePreference>('system');
  useEffect(() => {
    const unsubscribe = useSettingsStore.subscribe((state) => {
      setPreference(state.theme);
    });
    let active = true;
    void preAuthThemeService.get().then((theme) => {
      if (active) useSettingsStore.getState().setTheme(theme);
    }).catch(() => {
      if (active) useSettingsStore.getState().setTheme('system');
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  return <ThemeProvider preference={preference}>
    <PasswordListBootstrap>
      <ScreenSecurityGate>
        <SQLiteProvider databaseName={DATABASE_NAME} onInit={initializeDatabaseCipher}>
          <UserSettingsBootstrap>
            <>
              <StatusBar style="auto" />
              <AutoLockController />
              <Stack screenOptions={{ headerShown: false, animation: 'fade' }} />
            </>
          </UserSettingsBootstrap>
        </SQLiteProvider>
      </ScreenSecurityGate>
    </PasswordListBootstrap>
  </ThemeProvider>;
}
