import { File } from 'expo-file-system';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { Card, Screen, SecureInput, VaultlyButton } from '@/components/ui';
import { SQLiteUserSettingsRepository } from '@/database/repositories/SQLiteUserSettingsRepository';
import { useTheme } from '@/theme/theme';
import { createAuthService, createBiometricVaultService } from '@/services/container';
import { importDatabaseCopy } from '@/services/DatabaseImportService';
import { useAuthStore } from '@/store/authStore';

export default function ImportBackupScreen() {
  const db = useSQLiteContext();
  const unlock = useAuthStore((state) => state.unlock);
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
      const useBiometrics = await userSettings.getBiometricsEnabled();
      let biometricRestoreError: string | null = null;
      try {
        if (useBiometrics) {
          await biometricVault.enable();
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
      if (biometricRestoreError) {
        Alert.alert(
          'Sejf przywrócono bez biometrii',
          `Nie udało się przywrócić ustawienia biometrii: ${biometricRestoreError}`,
          [{ text: 'OK', onPress: () => router.replace('/(tabs)/vault') }],
        );
      } else {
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
