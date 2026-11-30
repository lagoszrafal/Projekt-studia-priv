import { Stack } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { DATABASE_NAME } from '@/database/schema';
import { initializeDatabaseCipher, preAuthThemeService } from '@/services/container';
import { ThemeProvider, type ThemePreference } from '@/theme/theme';
import { useSettingsStore } from '@/store/settingsStore';
import { AutoLockController } from '@/security/AutoLockController';
import { ScreenSecurityGate } from '@/security/ScreenSecurityGate';
import { UserSettingsBootstrap } from '@/security/UserSettingsBootstrap';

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
  </ThemeProvider>;
}
