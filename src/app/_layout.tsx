import { Stack } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { DATABASE_NAME } from '@/database/schema';
import { initializeDatabaseCipher } from '@/services/container';
import { ThemeProvider } from '@/theme/theme';
import { useSettingsStore } from '@/store/settingsStore';
import { useAuthStore } from '@/store/authStore';
import { AutoLockController } from '@/security/AutoLockController';
import { ScreenSecurityGate } from '@/security/ScreenSecurityGate';
import { UserSettingsBootstrap } from '@/security/UserSettingsBootstrap';

export default function RootLayout() {
  const preference = useSettingsStore((state) => state.theme);
  const authStatus = useAuthStore((state) => state.status);
  const databaseProviderKey = authStatus === 'LOCKED' || authStatus === 'FIRST_LAUNCH'
    ? 'locked-database'
    : 'active-database';
  return <ThemeProvider preference={preference}>
    <ScreenSecurityGate>
      <SQLiteProvider key={databaseProviderKey} databaseName={DATABASE_NAME} onInit={initializeDatabaseCipher}>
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
