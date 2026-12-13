import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { CredentialForm, type CredentialDraft } from '@/components/vault/CredentialForm';
import { Screen, VaultlyButton } from '@/components/ui';
import {
  completePendingAutofillGeneration,
  completePendingAutofillSave,
  getPendingAutofillGeneration,
  consumePendingAutofillSave,
} from '@/services/AutofillSaveBridge';
import { createVaultService } from '@/services/container';
import { ExpoSecureRandom } from '@/crypto/Random';
import {
  DEFAULT_PASSWORD_GENERATOR_OPTIONS,
  PasswordGeneratorService,
} from '@/services/PasswordGeneratorService';
import { useVaultStore } from '@/store/vaultStore';
import { useTheme } from '@/theme/theme';

const passwordGenerator = new PasswordGeneratorService(new ExpoSecureRandom());

export default function NewEntryScreen() {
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
  const db = useSQLiteContext();
  const { colors, spacing, typography } = useTheme();
  const addEntry = useVaultStore((state) => state.addEntry);
  const [draft, setDraft] = useState<CredentialDraft>({
    name: '', username: '', password: '', url: '', androidPackageName: '', notes: '', favorite: false,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const consumedRequestId = useRef<string | null>(null);
  const consumedGenerationId = useRef<string | null>(null);

  useEffect(() => {
    if (!autofillSaveId || consumedRequestId.current === autofillSaveId) return;
    consumedRequestId.current = autofillSaveId;
    void consumePendingAutofillSave(autofillSaveId)
      .then((pending) => {
        if (!pending) {
          setError('Nie znaleziono oczekujących danych logowania. Spróbuj ponownie z aplikacji lub witryny.');
          return;
        }
        setDraft((current) => ({
          ...current,
          name: pending.name,
          username: pending.username,
          password: pending.password,
          url: pending.url ?? '',
          androidPackageName: pending.androidPackageName ?? '',
        }));
      })
      .catch(() => setError('Nie udało się pobrać danych logowania z Android Autofill.'));
  }, [autofillSaveId]);

  useEffect(() => {
    const attemptId = autofillGenerateAttemptId ?? autofillGenerateId;
    if (!autofillGenerateId || !attemptId || consumedGenerationId.current === attemptId) return;
    consumedGenerationId.current = attemptId;
    void getPendingAutofillGeneration(autofillGenerateId)
      .then((pending) => {
        if (!pending) {
          setError('Nie znaleziono oczekujących danych dla generatora hasła.');
          return;
        }
        setDraft((current) => ({
          ...current,
          name: pending.name,
          username: pending.username,
          password: passwordGenerator.generate(DEFAULT_PASSWORD_GENERATOR_OPTIONS),
          url: pending.url ?? '',
          androidPackageName: pending.androidPackageName ?? '',
        }));
      })
      .catch(() => setError('Nie udało się przygotować wygenerowanego hasła.'));
  }, [autofillGenerateAttemptId, autofillGenerateId]);

  const cancel = useCallback(async () => {
    if (autofillGenerateId) {
      setLoading(true);
      setError(null);
      try {
        const completed = await completePendingAutofillGeneration(
          autofillGenerateId,
          false,
          null,
          null,
        );
        if (!completed) setError('Nie udało się wrócić do formularza logowania.');
      } catch {
        setError('Nie udało się anulować generowania hasła.');
      } finally {
        setLoading(false);
      }
      return;
    }
    if (!autofillSaveId) {
      router.back();
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await completePendingAutofillSave(autofillSaveId, false);
      router.replace('/(tabs)/vault');
    } catch {
      setError('Nie udało się anulować przekazania. Możesz ponowić próbę.');
    } finally {
      setLoading(false);
    }
  }, [autofillGenerateId, autofillSaveId]);

  useEffect(() => {
    if (!autofillSaveId && !autofillGenerateId) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      void cancel();
      return true;
    });
    return () => subscription.remove();
  }, [autofillGenerateId, autofillSaveId, cancel]);

  const save = async () => {
    if (!draft.name.trim() || !draft.password) { setError('Nazwa i hasło są wymagane.'); return; }
    setLoading(true); setError(null);
    try {
      const entry = await createVaultService(db).create({
        name: draft.name.trim(), username: draft.username.trim(), password: draft.password,
        url: draft.url.trim() || undefined,
        androidPackageName: draft.androidPackageName.trim() || undefined,
        notes: draft.notes.trim() || undefined, favorite: draft.favorite,
      });
      addEntry(entry);
      setDraft((value) => ({ ...value, password: '' }));
      if (autofillGenerateId) {
        try {
          const completed = await completePendingAutofillGeneration(
            autofillGenerateId,
            true,
            entry.username,
            entry.password,
          );
          if (!completed) {
            setError('Wpis został zapisany, ale nie udało się przekazać go do formularza logowania.');
            router.replace('/(tabs)/vault');
          }
        } catch {
          setError('Wpis został zapisany, ale nie udało się wrócić do formularza logowania.');
          router.replace('/(tabs)/vault');
        }
        return;
      }
      if (autofillSaveId) {
        try {
          await completePendingAutofillSave(autofillSaveId, true);
        } catch {
          setError('Wpis został zapisany, ale Android nie potwierdził zakończenia przekazania.');
        }
      }
      router.replace('/(tabs)/vault');
    } catch { setError('Nie udało się bezpiecznie zapisać wpisu.'); }
    finally { setLoading(false); }
  };

  return <Screen scroll contentStyle={{ gap: spacing.lg }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><VaultlyButton label="Wróć" variant="ghost" onPress={cancel} /><Text style={[typography.heading, { color: colors.textPrimary }]}>Nowy login</Text><View style={{ width: 64 }} /></View>
    <CredentialForm value={draft} onChange={setDraft} autoFocusName />
    {error ? <Text accessibilityRole="alert" style={[typography.caption, { color: colors.danger }]}>{error}</Text> : null}
    <VaultlyButton label="Zapisz" loading={loading} onPress={save} />
  </Screen>;
}
