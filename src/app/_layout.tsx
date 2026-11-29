import { Stack } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { DATABASE_NAME } from '@/database/schema';
import { initializeDatabaseCipher } from '@/services/container';
import { ThemeProvider } from '@/theme/theme';
import { useSettingsStore } from '@/store/settingsStore';
import { AutoLockController } from '@/security/AutoLockController';
import { ScreenSecurityGate } from '@/security/ScreenSecurityGate';
import { UserSettingsBootstrap } from '@/security/UserSettingsBootstrap';

export default function RootLayout() {
  const preference = useSettingsStore((state) => state.theme);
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
