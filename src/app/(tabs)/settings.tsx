import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { File } from 'expo-file-system';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Card, Screen, VaultlyButton } from '@/components/ui';
import { SQLiteUserSettingsRepository } from '@/database/repositories/SQLiteUserSettingsRepository';
import { createAppDataResetService, createBiometricVaultService, createVaultService, databaseCipherService, preAuthThemeService, vaultSession } from '@/services/container';
import { exportDatabaseCopy, exportPasswordList } from '@/services/DatabaseExportService';
import { importPasswordList } from '@/services/PasswordListImportService';
import { useSQLiteContext } from 'expo-sqlite';
import { useAuthStore } from '@/store/authStore';
import { useSettingsStore } from '@/store/settingsStore';
import type { AutoLockSeconds, ClipboardClearSeconds, SwipeAction, SwipeDirection } from '@/store/settingsStore';
import { useVaultStore } from '@/store/vaultStore';
import { useTheme, type ThemePreference } from '@/theme/theme';

const choices: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'Systemowy' },
  { value: 'light', label: 'Jasny' },
  { value: 'dark', label: 'Ciemny' },
];
const lockChoices: { value: AutoLockSeconds; label: string }[] = [
  { value: 0, label: 'Natychmiast' },
  { value: 30, label: 'Po 30 sekundach' },
  { value: 60, label: 'Po 1 minucie' },
  { value: 300, label: 'Po 5 minutach' },
  { value: 900, label: 'Po 15 minutach' },
];
const clipboardChoices: { value: ClipboardClearSeconds; label: string }[] = [
  { value: 30, label: 'Po 30 sekundach' },
  { value: 60, label: 'Po 1 minucie' },
  { value: 90, label: 'Po 1,5 minucie' },
  { value: null, label: 'Nie czyścić automatycznie' },
];
const swipeActionChoices: { value: SwipeAction; label: string }[] = [
  { value: 'delete', label: 'Usuń (po potwierdzeniu)' },
  { value: 'edit', label: 'Edytuj' },
  { value: 'copy', label: 'Skopiuj hasło do schowka' },
  { value: 'favorite', label: 'Zmień oznaczenie jako ulubione' },
];
const swipeDirections: { value: SwipeDirection; label: string }[] = [
  { value: 'left', label: 'Przesunięcie w lewo' },
  { value: 'right', label: 'Przesunięcie w prawo' },
];

function RadioChoice({ checked, label, onPress, disabled = false }: { checked: boolean; label: string; onPress: () => void; disabled?: boolean }) {
  const { colors, spacing, typography } = useTheme();
  return <Pressable
    accessibilityRole="radio"
    accessibilityState={{ checked, disabled }}
    disabled={disabled}
    onPress={onPress}
    style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 12, opacity: disabled ? 0.5 : 1 }}
  >
    <MaterialCommunityIcons
      name={checked ? 'radiobox-marked' : 'radiobox-blank'}
      color={checked ? colors.accent : colors.textSecondary}
      size={24}
    />
    <Text style={[typography.body, { color: colors.textPrimary }]}>{label}</Text>
  </Pressable>;
}

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const [resetting, setResetting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingPasswords, setExportingPasswords] = useState(false);
  const [importingPasswords, setImportingPasswords] = useState(false);
  const [autoLockSaving, setAutoLockSaving] = useState(false);
  const [otherSettingsSaving, setOtherSettingsSaving] = useState(false);
  const [biometricsEnabled, setBiometricsEnabled] = useState(false);
  const [biometricsAvailable, setBiometricsAvailable] = useState(false);
  const [biometricsLoading, setBiometricsLoading] = useState(true);
  const selected = useSettingsStore((state) => state.theme);
  const setTheme = useSettingsStore((state) => state.setTheme);
  const autoLockSeconds = useSettingsStore((state) => state.autoLockSeconds);
  const setAutoLockSeconds = useSettingsStore((state) => state.setAutoLockSeconds);
  const clipboardClearSeconds = useSettingsStore((state) => state.clipboardClearSeconds);
  const setClipboardClearSeconds = useSettingsStore((state) => state.setClipboardClearSeconds);
  const swipeActions = useSettingsStore((state) => state.swipeActions);
  const setSwipeAction = useSettingsStore((state) => state.setSwipeAction);
  const resetSettings = useSettingsStore((state) => state.resetToDefaults);
  const lock = useAuthStore((state) => state.lock);
  const resetForOnboarding = useAuthStore((state) => state.resetForOnboarding);
  const clearSensitiveState = useVaultStore((state) => state.clearSensitiveState);
  const { colors, spacing, typography } = useTheme();

  const ensureUnlockedDatabase = useCallback(async () => {
    if (!vaultSession.isOpen()) {
      throw new Error('Sejf jest zablokowany. Odblokuj go ponownie.');
    }
    await databaseCipherService.reapplyActiveKey(db);
  }, [db]);

  const saveAutoLockPreference = async (seconds: AutoLockSeconds) => {
    if (autoLockSaving || autoLockSeconds === seconds) return;
    setAutoLockSaving(true);
    try {
      await ensureUnlockedDatabase();
      await new SQLiteUserSettingsRepository(db).setAutoLockSeconds(seconds);
      setAutoLockSeconds(seconds);
    } catch (error) {
      Alert.alert(
        'Nie można zapisać czasu blokady',
        error instanceof Error ? error.message : 'Wystąpił nieznany błąd.',
      );
    } finally {
      setAutoLockSaving(false);
    }
  };

  const saveThemePreference = async (theme: ThemePreference) => {
    if (otherSettingsSaving || selected === theme) return;
    setOtherSettingsSaving(true);
    try {
      await ensureUnlockedDatabase();
      await new SQLiteUserSettingsRepository(db).setTheme(theme);
      await preAuthThemeService.set(theme);
      setTheme(theme);
    } catch (error) {
      Alert.alert(
        'Nie można zapisać motywu',
        error instanceof Error ? error.message : 'Wystąpił nieznany błąd.',
      );
    } finally {
      setOtherSettingsSaving(false);
    }
  };

  const saveClipboardClearPreference = async (seconds: ClipboardClearSeconds) => {
    if (otherSettingsSaving || clipboardClearSeconds === seconds) return;
    setOtherSettingsSaving(true);
    try {
      await ensureUnlockedDatabase();
      await new SQLiteUserSettingsRepository(db).setClipboardClearSeconds(seconds);
      setClipboardClearSeconds(seconds);
    } catch (error) {
      Alert.alert(
        'Nie można zapisać ustawienia schowka',
        error instanceof Error ? error.message : 'Wystąpił nieznany błąd.',
      );
    } finally {
      setOtherSettingsSaving(false);
    }
  };

  const saveSwipeAction = async (direction: SwipeDirection, action: SwipeAction) => {
    if (otherSettingsSaving || swipeActions[direction] === action) return;
    setOtherSettingsSaving(true);
    try {
      await ensureUnlockedDatabase();
      await new SQLiteUserSettingsRepository(db).setSwipeAction(direction, action);
      setSwipeAction(direction, action);
    } catch (error) {
      Alert.alert(
        'Nie można zapisać działania przesunięcia',
        error instanceof Error ? error.message : 'Wystąpił nieznany błąd.',
      );
    } finally {
      setOtherSettingsSaving(false);
    }
  };

  useEffect(() => {
    let active = true;
    if (!databaseCipherService.isKeyed(db) || !vaultSession.isOpen()) {
      void Promise.resolve().then(() => {
        if (!active) return;
        setBiometricsEnabled(false);
        setBiometricsAvailable(false);
        setBiometricsLoading(false);
      });
      return () => { active = false; };
    }
    const biometricService = createBiometricVaultService();
    const userSettings = new SQLiteUserSettingsRepository(db);
    ensureUnlockedDatabase()
      .then(() => Promise.all([
        userSettings.getBiometricsEnabled(),
        biometricService.isEnabled(),
        biometricService.isAvailable(),
      ]))
      .then(async ([savedPreference, operationallyEnabled, available]) => {
        let enabled = savedPreference ?? operationallyEnabled;
        if (savedPreference === null) await userSettings.setBiometricsEnabled(enabled);
        if (enabled && !operationallyEnabled) {
          enabled = false;
          await userSettings.setBiometricsEnabled(false);
        }
        if (!active) return;
        setBiometricsEnabled(enabled);
        setBiometricsAvailable(available);
        if (!enabled && operationallyEnabled) await biometricService.disable();
      })
      .catch((error: unknown) => {
        if (!active) return;
        Alert.alert(
          'Nie udało się odczytać ustawień biometrii',
          error instanceof Error ? error.message : 'Wystąpił nieznany błąd.',
        );
      })
      .finally(() => {
        if (active) setBiometricsLoading(false);
      });
    return () => { active = false; };
  }, [db, ensureUnlockedDatabase]);

  const setBiometricsEnabledPreference = async (enabled: boolean) => {
    if (biometricsLoading || biometricsEnabled === enabled) return;
    setBiometricsLoading(true);
    const biometricService = createBiometricVaultService();
    const userSettings = new SQLiteUserSettingsRepository(db);
    try {
      await ensureUnlockedDatabase();
      if (enabled) {
        await biometricService.enable(db);
        try {
          await userSettings.setBiometricsEnabled(true);
        } catch (error) {
          await biometricService.disable();
          throw error;
        }
      } else {
        await biometricService.disable();
        await userSettings.setBiometricsEnabled(false);
      }
      setBiometricsEnabled(enabled);
    } catch (error) {
      Alert.alert(
        enabled ? 'Nie można włączyć biometrii' : 'Nie można wyłączyć biometrii',
        error instanceof Error ? error.message : 'Wystąpił nieznany błąd.',
      );
    } finally {
      setBiometricsLoading(false);
    }
  };

  const exportDatabase = async () => {
    setExporting(true);
    try {
      if (!vaultSession.isOpen()) {
        throw new Error('Odblokuj sejf przed eksportem kopii.');
      }
      await ensureUnlockedDatabase();
      await exportDatabaseCopy(db, databaseCipherService);
    } catch (error) {
      Alert.alert(
        'Nie udało się wyeksportować bazy',
        error instanceof Error ? error.message : 'Wystąpił nieznany błąd podczas eksportu.',
      );
    } finally {
      setExporting(false);
    }
  };

  const confirmDatabaseExport = () => {
    Alert.alert(
      'Wyeksportować kopię sejfu?',
      'Przenośny plik .vaultly zawiera zaszyfrowaną bazę oraz parametry KDF. Do przywrócenia na tym lub innym urządzeniu będzie potrzebne hasło główne.',
      [
        { text: 'Anuluj', style: 'cancel' },
        { text: 'Eksportuj', onPress: () => { void exportDatabase(); } },
      ],
    );
  };

  const exportPasswordsAsJson = async () => {
    setExportingPasswords(true);
    try {
      if (!vaultSession.isOpen()) {
        throw new Error('Odblokuj sejf przed eksportem listy haseł.');
      }
      const entries = await createVaultService(db).getAll();
      await exportPasswordList(entries);
      Alert.alert('Eksport zakończony', 'Hasła zostały pomyślnie wyeksportowane.');
    } catch (error) {
      Alert.alert(
        'Nie udało się wyeksportować listy haseł',
        error instanceof Error ? error.message : 'Wystąpił nieznany błąd podczas eksportu.',
      );
    } finally {
      setExportingPasswords(false);
    }
  };

  const confirmPasswordListExport = () => {
    Alert.alert(
      'Wyeksportować jawną listę haseł?',
      'Plik JSON będzie zawierał loginy, hasła, adresy URL i notatki bez szyfrowania. Każda osoba mająca dostęp do pliku będzie mogła je odczytać. Zapisz go w bezpiecznym miejscu i usuń po użyciu.',
      [
        { text: 'Anuluj', style: 'cancel' },
        { text: 'Eksportuj JSON', style: 'destructive', onPress: () => { void exportPasswordsAsJson(); } },
      ],
    );
  };

  const importPasswordsFromJson = async () => {
    setImportingPasswords(true);
    try {
      if (!vaultSession.isOpen()) {
        throw new Error('Odblokuj sejf przed importem listy haseł.');
      }
      const selection = await File.pickFileAsync({ mimeTypes: 'application/json' });
      if (selection.canceled) return;
      const result = await importPasswordList(
        await selection.result.text(),
        createVaultService(db),
      );
      Alert.alert(
        'Import zakończony',
        `Dodano ${result.imported} wpisów. Pominięto ${result.skipped} identycznych wpisów.`,
      );
    } catch (error) {
      Alert.alert(
        'Nie udało się zaimportować listy haseł',
        error instanceof Error ? error.message : 'Wystąpił nieznany błąd podczas importu.',
      );
    } finally {
      setImportingPasswords(false);
    }
  };

  const logout = () => {
    vaultSession.lock();
    databaseCipherService.lockDatabase(db);
    clearSensitiveState();
    lock();
    router.replace('/unlock');
  };

  const confirmLogout = () => {
    Alert.alert('Wylogować?', 'Po wylogowaniu aplikacja zablokuje sejf i będziesz musiał ponownie wpisać hasło główne.', [
      { text: 'Anuluj', style: 'cancel' },
      { text: 'Wyloguj się', onPress: logout },
    ]);
  };

  const resetApplication = async () => {
    setResetting(true);
    try {
      await ensureUnlockedDatabase();
      await createAppDataResetService(db).reset();
      clearSensitiveState();
      resetSettings();
      await preAuthThemeService.set('system').catch(() => undefined);
      resetForOnboarding();
      router.replace('/onboarding');
    } catch {
      clearSensitiveState();
      lock();
      Alert.alert(
        'Nie udało się dokończyć resetu',
        'Sejf został zablokowany; dane mogły zostać częściowo usunięte. Uruchom ponownie aplikację, aby odzyskać stan, a jeśli reset nie został dokończony, spróbuj ponownie.',
      );
      router.replace('/unlock');
    } finally {
      setResetting(false);
    }
  };

  const confirmApplicationReset = () => {
    Alert.alert(
      'Usunąć wszystkie dane?',
      'Ta operacja bezpowrotnie usunie lokalny sejf, zapisane poświadczenia, ustawienia, dostęp biometryczny i tymczasowe kopie. Pliki kopii zapisane poza aplikacją nie zostaną usunięte. Aplikację będzie trzeba skonfigurować od początku.',
      [
        { text: 'Anuluj', style: 'cancel' },
        { text: 'Usuń wszystko', style: 'destructive', onPress: resetApplication },
      ],
    );
  };

  return <Screen scroll contentStyle={{ gap: spacing.xl }}>
    <Text style={[typography.title, { color: colors.textPrimary }]}>Ustawienia</Text>
    <View style={{ gap: spacing.sm }}>
      <Text style={[typography.label, { color: colors.textPrimary }]}>Motyw</Text>
      <Card>{choices.map((choice) => <RadioChoice key={choice.value} checked={selected === choice.value} label={choice.label} disabled={otherSettingsSaving} onPress={() => { void saveThemePreference(choice.value); }} />)}</Card>
    </View>
    <View style={{ gap: spacing.sm }}>
      <Text style={[typography.label, { color: colors.textPrimary }]}>Automatyczna blokada</Text>
      <Card>{lockChoices.map((choice) => <RadioChoice key={choice.value} checked={autoLockSeconds === choice.value} label={choice.label} disabled={autoLockSaving} onPress={() => { void saveAutoLockPreference(choice.value); }} />)}</Card>
    </View>
    <View style={{ gap: spacing.sm }}>
      <Text style={[typography.label, { color: colors.textPrimary }]}>Czyszczenie schowka</Text>
      <Card>{clipboardChoices.map((choice) => <RadioChoice key={String(choice.value ?? 'never')} checked={clipboardClearSeconds === choice.value} label={choice.label} disabled={otherSettingsSaving} onPress={() => { void saveClipboardClearPreference(choice.value); }} />)}</Card>
    </View>
    <View style={{ gap: spacing.sm }}>
      <Text style={[typography.label, { color: colors.textPrimary }]}>Działanie przesunięcia wpisu</Text>
      <Card>
        <Text style={[typography.body, { color: colors.textSecondary, marginBottom: spacing.sm }]}>
          Przesuń wpis na liście w wybranym kierunku, aby wykonać przypisaną akcję.
        </Text>
        {swipeDirections.map((direction) => <View key={direction.value} style={{ marginTop: spacing.sm }}>
          <Text style={[typography.label, { color: colors.textPrimary }]}>{direction.label}</Text>
          {swipeActionChoices.map((choice) => <RadioChoice
            key={choice.value}
            checked={swipeActions[direction.value] === choice.value}
            label={choice.label}
            disabled={otherSettingsSaving}
            onPress={() => { void saveSwipeAction(direction.value, choice.value); }}
          />)}
        </View>)}
      </Card>
    </View>
    <View style={{ gap: spacing.sm }}>
      <Text style={[typography.label, { color: colors.textPrimary }]}>Biometria</Text>
      <Card>
        <Text style={[typography.body, { color: colors.textSecondary, marginBottom: spacing.sm }]}>
          Pozwala odblokować sejf odciskiem palca lub inną silną metodą biometryczną.
        </Text>
        <RadioChoice
          checked={biometricsEnabled}
          label="Używaj biometrii"
          disabled={biometricsLoading || !biometricsAvailable}
          onPress={() => { void setBiometricsEnabledPreference(true); }}
        />
        <RadioChoice
          checked={!biometricsEnabled}
          label="Nie używaj biometrii"
          disabled={biometricsLoading}
          onPress={() => { void setBiometricsEnabledPreference(false); }}
        />
        {!biometricsLoading && !biometricsAvailable ? (
          <Text style={[typography.caption, { color: colors.danger, marginTop: spacing.xs }]}>
            Na tym urządzeniu nie skonfigurowano dostępnej, silnej biometrii.
          </Text>
        ) : null}
      </Card>
    </View>
    <View style={{ gap: spacing.sm }}>
      <Text style={[typography.label, { color: colors.textPrimary }]}>Import i eksport</Text>
      <Card>
        <Text style={[typography.body, { color: colors.textSecondary, marginBottom: spacing.md }]}>
          Tworzy przenośną, zaszyfrowaną kopię sejfu, którą można przywrócić podczas inicjalizacji aplikacji za pomocą hasła głównego.
        </Text>
        <VaultlyButton
          label="Eksportuj bazę danych"
          variant="secondary"
          loading={exporting}
          disabled={resetting || exportingPasswords || importingPasswords}
          onPress={confirmDatabaseExport}
        />
        <Text style={[typography.body, { color: colors.textSecondary, marginTop: spacing.md }]}>
          Jawny eksport JSON zawiera hasła bez szyfrowania. Chroń plik przed dostępem innych osób.
        </Text>
        <VaultlyButton
          label="Eksportuj listę haseł (JSON)"
          variant="secondary"
          loading={exportingPasswords}
          disabled={resetting || exporting || importingPasswords}
          onPress={confirmPasswordListExport}
        />
        <Text style={[typography.body, { color: colors.textSecondary, marginTop: spacing.md }]}>
        </Text>
        <VaultlyButton
          label="Importuj listę haseł (JSON)"
          variant="secondary"
          loading={importingPasswords}
          disabled={resetting || exporting || exportingPasswords}
          onPress={() => { void importPasswordsFromJson(); }}
        />
      </Card>
    </View>
    <View style={{ gap: spacing.sm }}>
      <VaultlyButton label="Wyloguj się" variant="secondary" disabled={resetting || exporting || exportingPasswords || importingPasswords} onPress={confirmLogout} />
      <VaultlyButton label="Usuń dane aplikacji" loading={resetting} disabled={resetting || exporting || exportingPasswords || importingPasswords} style={{ backgroundColor: colors.danger }} onPress={confirmApplicationReset} />
    </View>
  </Screen>;
}
