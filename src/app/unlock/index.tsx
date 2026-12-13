import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { BrandMark, Card, Screen, SecureInput, VaultlyButton } from '@/components/ui';
import { useTheme } from '@/theme/theme';
import { createAuthService, createBiometricVaultService, createVaultService, databaseCipherService, vaultSession } from '@/services/container';
import { LegacyDatabaseUnsupportedError } from '@/database/DatabaseCipherService';
import { useAuthStore } from '@/store/authStore';
import { useVaultStore } from '@/store/vaultStore';
import { completePendingAutofillGeneration } from '@/services/AutofillSaveBridge';

export default function UnlockScreen() {
  const params = useLocalSearchParams<{
    autofillSaveId?: string | string[];
    autofillGenerateId?: string | string[];
    autofillGenerateAttemptId?: string | string[];
  }>();
  const autofillSaveId = Array.isArray(params.autofillSaveId)
    ? params.autofillSaveId[0]
    : params.autofillSaveId;
  const autofillGenerateId = Array.isArray(params.autofillGenerateId)
    ? params.autofillGenerateId[0]
    : params.autofillGenerateId;
  const autofillGenerateAttemptId = Array.isArray(params.autofillGenerateAttemptId)
    ? params.autofillGenerateAttemptId[0]
    : params.autofillGenerateAttemptId;
  const biometricAttemptId = autofillGenerateAttemptId ?? autofillGenerateId ?? 'unlock-screen';
  const [password, setPassword] = useState('');
  const [biometricsEnabled, setBiometricsEnabled] = useState(false);
  const biometricAttemptedFor = useRef<string | null>(null);
  const [appState, setAppState] = useState(AppState.currentState);
  const db = useSQLiteContext();
  const status = useAuthStore((state) => state.status);
  const error = useAuthStore((state) => state.errorMessage);
  const beginUnlock = useAuthStore((state) => state.beginUnlock);
  const markUnlocked = useAuthStore((state) => state.unlock);
  const unlockFailed = useAuthStore((state) => state.unlockFailed);
  const clearSensitiveState = useVaultStore((state) => state.clearSensitiveState);
  const setEntries = useVaultStore((state) => state.setEntries);
  const { colors, spacing, typography } = useTheme();

  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppState);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    let active = true;
    const biometricService = createBiometricVaultService();
    biometricService.isEnabled()
      .then((enabled) => {
        if (active) setBiometricsEnabled(enabled);
      })
      .catch(() => { if (active) setBiometricsEnabled(false); });
    return () => { active = false; };
  }, []);

  const finishUnlock = useCallback(() => {
    markUnlocked();
    if (autofillGenerateId) {
      router.replace({
        pathname: '/entry/new',
        params: { autofillGenerateId, autofillGenerateAttemptId },
      });
    } else {
      router.replace(autofillSaveId
        ? { pathname: '/entry/new', params: { autofillSaveId } }
        : '/(tabs)/vault');
    }
  }, [autofillGenerateAttemptId, autofillGenerateId, autofillSaveId, markUnlocked]);

  const cancelAutofillGeneration = useCallback(async () => {
    if (!autofillGenerateId) return;
    try {
      const completed = await completePendingAutofillGeneration(autofillGenerateId, false, null, null);
      if (!completed) {
        unlockFailed('Nie udało się wrócić do formularza logowania.');
      }
    } catch {
      unlockFailed('Nie udało się anulować generowania hasła.');
    }
  }, [autofillGenerateId, unlockFailed]);

  useEffect(() => {
    if (!autofillGenerateId) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      void cancelAutofillGeneration();
      return true;
    });
    return () => subscription.remove();
  }, [autofillGenerateId, cancelAutofillGeneration]);

  const loadVaultAndFinish = useCallback(async (): Promise<boolean> => {
    try {
      setEntries(await createVaultService(db).getAll());
      finishUnlock();
      return true;
    } catch {
      vaultSession.lock();
      databaseCipherService.lockDatabase(db);
      clearSensitiveState();
      unlockFailed('Nie udało się wczytać zapisanych wpisów. Spróbuj ponownie.');
      return false;
    }
  }, [clearSensitiveState, db, finishUnlock, setEntries, unlockFailed]);

  const unlock = async () => {
    if (!password || status === 'UNLOCKING') return;
    clearSensitiveState();
    beginUnlock();
    try {
      await createAuthService(db).unlock(password);
      await loadVaultAndFinish();
    } catch (error) {
      vaultSession.lock();
      databaseCipherService.lockDatabase(db);
      unlockFailed(error instanceof LegacyDatabaseUnsupportedError
        ? error.message
        : 'Nie udało się odblokować sejfu. Sprawdź hasło i spróbuj ponownie.');
    } finally {
      setPassword('');
    }
  };

  const unlockWithBiometrics = useCallback(async () => {
    if (status === 'UNLOCKING') return;
    clearSensitiveState();
    beginUnlock();
    try {
      const unlocked = await createBiometricVaultService().unlock(db);
      if (!unlocked) {
        setBiometricsEnabled(false);
        unlockFailed('Biometria została wyłączona. Użyj hasła głównego.');
        return;
      }
      await loadVaultAndFinish();
    } catch (error) {
      vaultSession.lock();
      databaseCipherService.lockDatabase(db);
      unlockFailed(error instanceof LegacyDatabaseUnsupportedError
        ? error.message
        : 'Nie udało się potwierdzić tożsamości. Użyj hasła głównego.');
    }
  }, [beginUnlock, clearSensitiveState, db, loadVaultAndFinish, setBiometricsEnabled, status, unlockFailed]);

  useEffect(() => {
    if (
      !biometricsEnabled ||
      status !== 'LOCKED' ||
      appState !== 'active' ||
      biometricAttemptedFor.current === biometricAttemptId
    ) return;
    biometricAttemptedFor.current = biometricAttemptId;
    void unlockWithBiometrics();
  }, [
    biometricAttemptId,
    biometricsEnabled,
    appState,
    status,
    unlockWithBiometrics,
  ]);

  return <Screen contentStyle={{ justifyContent: 'center', gap: spacing.xl }}>
    <View style={{ alignItems: 'center', gap: spacing.md }}><BrandMark /><Text style={[typography.title, { color: colors.textPrimary }]}>Witaj ponownie</Text></View>
    <SecureInput label="Hasło główne" value={password} onChangeText={setPassword} onSubmitEditing={unlock} returnKeyType="done" />
    {error ? <Text accessibilityRole="alert" style={[typography.caption, { color: colors.danger }]}>{error}</Text> : null}
    <VaultlyButton label="Odblokuj" loading={status === 'UNLOCKING'} disabled={!password} onPress={unlock} />
    {biometricsEnabled ? <VaultlyButton label="Odblokuj biometrią" variant="secondary" disabled={status === 'UNLOCKING'} onPress={unlockWithBiometrics} /> : null}
    {autofillGenerateId ? <VaultlyButton label="Anuluj i wróć" variant="ghost" disabled={status === 'UNLOCKING'} onPress={cancelAutofillGeneration} /> : null}
    <Card><Text style={[typography.caption, { color: colors.textSecondary }]}>Hasło główne pozostaje tylko w pamięci na czas wyprowadzania klucza i nie jest zapisywane.</Text></Card>
  </Screen>;
}
