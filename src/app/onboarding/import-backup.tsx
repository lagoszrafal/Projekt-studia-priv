import { File } from 'expo-file-system';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { Card, Screen, SecureInput, VaultlyButton } from '@/components/ui';
import { SQLiteUserSettingsRepository } from '@/database/repositories/SQLiteUserSettingsRepository';
import { useTheme } from '@/theme/theme';
import { createAuthService, createBiometricVaultService, preAuthThemeService } from '@/services/container';
import { importDatabaseCopy } from '@/services/DatabaseImportService';
import { useAuthStore } from '@/store/authStore';
import { useSettingsStore } from '@/store/settingsStore';
import type { AutoLockSeconds, ClipboardClearSeconds } from '@/types/Settings';
import type { ThemePreference } from '@/theme/theme';

const DEFAULT_AUTO_LOCK_SECONDS: AutoLockSeconds = 30;
const DEFAULT_CLIPBOARD_CLEAR_SECONDS: ClipboardClearSeconds = 30;
const DEFAULT_THEME: ThemePreference = 'system';

export default function ImportBackupScreen() {
  const db = useSQLiteContext();
  const unlock = useAuthStore((state) => state.unlock);
  const setTheme = useSettingsStore((state) => state.setTheme);
  const setAutoLockSeconds = useSettingsStore((state) => state.setAutoLockSeconds);
  const setClipboardClearSeconds = useSettingsStore((state) => state.setClipboardClearSeconds);
  const { colors, spacing, typography } = useTheme();
  const [backupUri, setBackupUri] = useState<string | null>(null);
  const [backupName, setBackupName] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chooseBackup = async () => {
    setError(null);
    try {
      const result = await File.pickFileAsync({ mimeTypes: '*/*' });
      if (result.canceled) return;
      setBackupUri(result.result.uri);
      setBackupName(result.result.name);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Nie udało się wybrać pliku kopii.');
    }
  };

  const restoreBackup = async () => {
    if (!backupUri || !password) {
      setError('Wybierz plik kopii i wpisz hasło główne.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await importDatabaseCopy(backupUri, password, createAuthService(db));
      const userSettings = new SQLiteUserSettingsRepository(db);
      const biometricVault = createBiometricVaultService();
      const settingsRestoreWarnings: string[] = [];

      try {
        const savedTheme = await userSettings.getTheme();
        const theme = savedTheme ?? DEFAULT_THEME;
        if (savedTheme === null) await userSettings.setTheme(theme);
        setTheme(theme);
        await preAuthThemeService.set(theme);
      } catch (reason) {
        settingsRestoreWarnings.push(`Motyw: ${reason instanceof Error ? reason.message : 'nieznany błąd.'}`);
        setTheme(DEFAULT_THEME);
        await preAuthThemeService.set(DEFAULT_THEME);
      }

      try {
        const savedAutoLockSeconds = await userSettings.getAutoLockSeconds();
        const autoLockSeconds = savedAutoLockSeconds ?? DEFAULT_AUTO_LOCK_SECONDS;
        if (savedAutoLockSeconds === null) await userSettings.setAutoLockSeconds(autoLockSeconds);
        setAutoLockSeconds(autoLockSeconds);
      } catch (reason) {
        settingsRestoreWarnings.push(`Automatyczna blokada: ${reason instanceof Error ? reason.message : 'nieznany błąd.'}`);
        setAutoLockSeconds(DEFAULT_AUTO_LOCK_SECONDS);
      }

      try {
        const savedClipboardClearSeconds = await userSettings.getClipboardClearSeconds();
        const clipboardClearSeconds = savedClipboardClearSeconds === undefined
          ? DEFAULT_CLIPBOARD_CLEAR_SECONDS
          : savedClipboardClearSeconds;
        if (savedClipboardClearSeconds === undefined) {
          await userSettings.setClipboardClearSeconds(clipboardClearSeconds);
        }
        setClipboardClearSeconds(clipboardClearSeconds);
      } catch (reason) {
        settingsRestoreWarnings.push(`Czyszczenie schowka: ${reason instanceof Error ? reason.message : 'nieznany błąd.'}`);
        setClipboardClearSeconds(DEFAULT_CLIPBOARD_CLEAR_SECONDS);
      }

      let useBiometrics = false;
      try {
        const savedBiometricPreference = await userSettings.getBiometricsEnabled();
        useBiometrics = savedBiometricPreference ?? false;
        if (savedBiometricPreference === null) await userSettings.setBiometricsEnabled(false);
      } catch (reason) {
        settingsRestoreWarnings.push(`Biometria: ${reason instanceof Error ? reason.message : 'nieznany błąd.'}`);
      }
      let biometricRestoreError: string | null = null;
      try {
        if (useBiometrics) {
          await biometricVault.enable(db);
        } else {
          await biometricVault.disable();
        }
      } catch (reason) {
        biometricRestoreError = reason instanceof Error ? reason.message : 'Wystąpił nieznany błąd.';
        if (useBiometrics) {
          try {
            await userSettings.setBiometricsEnabled(false);
          } catch (saveError) {
            biometricRestoreError += ` Nie udało się zaktualizować ustawienia w bazie: ${
              saveError instanceof Error ? saveError.message : 'nieznany błąd.'
            }`;
          }
        }
      }
      setPassword('');
      unlock();
      const restoreWarnings = [
        ...settingsRestoreWarnings,
        biometricRestoreError ? `Biometria: ${biometricRestoreError}` : null,
      ].filter((warning): warning is string => warning !== null);
      if (restoreWarnings.length > 0) {
        Alert.alert(
          'Sejf przywrócono z problemami ustawień',
          restoreWarnings.join('\n'),
          [{ text: 'OK', onPress: () => {
            router.dismissAll();
            router.replace('/(tabs)/vault');
          } }],
        );
      } else {
        router.dismissAll();
        router.replace('/(tabs)/vault');
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Nie udało się przywrócić kopii.');
      setPassword('');
    } finally {
      setLoading(false);
    }
  };

  return <Screen scroll contentStyle={{ gap: spacing.xl }}>
    <View style={{ gap: spacing.sm }}>
      <Text style={[typography.title, { color: colors.textPrimary }]}>Przywróć sejf</Text>
      <Text style={[typography.body, { color: colors.textSecondary }]}>
        Wybierz przenośną kopię Vaultly i podaj hasło główne, którym została zabezpieczona.
      </Text>
    </View>
    <Card>
      <Text style={[typography.caption, { color: colors.textSecondary }]}>
        Plik kopii zawiera zaszyfrowaną bazę oraz publiczne parametry potrzebne do wyprowadzenia klucza. Hasło jest wymagane do odszyfrowania sejfu.
      </Text>
    </Card>
    <VaultlyButton
      label={backupName ?? 'Wybierz plik kopii'}
      variant="secondary"
      disabled={loading}
      onPress={() => { void chooseBackup(); }}
    />
    <SecureInput
      label="Hasło główne"
      value={password}
      onChangeText={setPassword}
      textContentType="password"
    />
    {error ? <Text accessibilityRole="alert" style={[typography.caption, { color: colors.danger }]}>{error}</Text> : null}
    <VaultlyButton
      label="Przywróć sejf"
      loading={loading}
      disabled={!backupUri || !password}
      onPress={() => { void restoreBackup(); }}
    />
  </Screen>;
}
