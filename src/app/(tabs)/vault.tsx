import { useCallback, useState } from 'react';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Alert, ScrollView, Text, View } from 'react-native';
import { BrandMark, EmptyState, Screen, VaultlyButton, VaultlyInput } from '@/components/ui';
import { CredentialRow } from '@/components/vault/CredentialRow';
import { ExpoClipboardService } from '@/services/ClipboardService';
import { createVaultService, databaseCipherService, vaultSession } from '@/services/container';
import { useSettingsStore } from '@/store/settingsStore';
import { useVaultStore } from '@/store/vaultStore';
import { useTheme } from '@/theme/theme';
import type { SwipeDirection } from '@/types/Settings';
import type { VaultEntry } from '@/types/VaultEntry';

export default function VaultScreen() {
  const db = useSQLiteContext();
  const entries = useVaultStore((state) => state.entries);
  const setEntries = useVaultStore((state) => state.setEntries);
  const updateEntry = useVaultStore((state) => state.updateEntry);
  const removeEntry = useVaultStore((state) => state.removeEntry);
  const swipeActions = useSettingsStore((state) => state.swipeActions);
  const clipboardClearSeconds = useSettingsStore((state) => state.clipboardClearSeconds);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { colors, spacing, typography } = useTheme();
  useFocusEffect(useCallback(() => {
    let active = true;
    if (!databaseCipherService.isKeyed(db) || !vaultSession.isOpen()) {
      void Promise.resolve().then(() => {
        if (!active) return;
        setError(null);
        setEntries([]);
      });
      return () => { active = false; };
    }
    createVaultService(db).getAll()
      .then((items) => { if (active) { setEntries(items); setError(null); } })
      .catch(() => { if (active) setError('Nie udało się odczytać sejfu.'); });
    return () => { active = false; };
  }, [db, setEntries]));
  const handleSwipe = useCallback(async (entry: VaultEntry, direction: SwipeDirection) => {
    const action = swipeActions[direction];
    if (action === 'delete') {
      Alert.alert('Usunąć wpis?', 'Tej operacji nie można cofnąć w aplikacji.', [
        { text: 'Anuluj', style: 'cancel' },
        {
          text: 'Usuń',
          style: 'destructive',
          onPress: () => {
            void createVaultService(db).delete(entry.id)
              .then(() => removeEntry(entry.id))
              .catch(() => Alert.alert('Błąd', 'Nie udało się usunąć wpisu.'));
          },
        },
      ]);
      return;
    }
    if (action === 'edit') {
      router.push(`/entry/${entry.id}/edit` as Href);
      return;
    }
    if (action === 'copy') {
      try {
        await new ExpoClipboardService().copySecret(entry.password, clipboardClearSeconds);
        Alert.alert('Skopiowano', 'Hasło zostało skopiowane do schowka.');
      } catch {
        Alert.alert('Błąd', 'Nie udało się skopiować hasła do schowka.');
      }
      return;
    }
    try {
      const updated = await createVaultService(db).update({ ...entry, favorite: !entry.favorite });
      updateEntry(updated);
    } catch {
      Alert.alert('Błąd', 'Nie udało się zmienić oznaczenia ulubionego wpisu.');
    }
  }, [clipboardClearSeconds, db, removeEntry, swipeActions, updateEntry]);
  const normalized = query.trim().toLocaleLowerCase('pl-PL');
  const filtered = [...entries]
    .sort((first, second) => Number(second.favorite) - Number(first.favorite) || second.updatedAt - first.updatedAt)
    .filter((entry) => !normalized || [entry.name, entry.username, entry.url ?? ''].some((value) => value.toLocaleLowerCase('pl-PL').includes(normalized)));
  return <Screen contentStyle={{ gap: spacing.lg }}>
    <BrandMark />
    <View><Text style={[typography.title, { color: colors.textPrimary }]}>Twój sejf</Text><Text style={[typography.body, { color: colors.textSecondary }]}>{entries.length} {entries.length === 1 ? 'wpis' : 'wpisów'}</Text></View>
    <VaultlyInput label="Wyszukiwanie" placeholder="Przeszukaj sejf" value={query} onChangeText={setQuery} />
    {error ? <Text accessibilityRole="alert" style={[typography.caption, { color: colors.danger }]}>{error}</Text> : null}
    <ScrollView contentContainerStyle={{ gap: spacing.sm, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
      {filtered.length ? filtered.map((entry) => (
        <CredentialRow
          key={entry.id}
          entry={entry}
          leftAction={swipeActions.left}
          rightAction={swipeActions.right}
          onPress={() => router.push({ pathname: '/entry/[id]', params: { id: entry.id } })}
          onSwipe={(direction) => { void handleSwipe(entry, direction); }}
        />
      )) : (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <EmptyState
            title={entries.length ? 'Brak wyników' : 'Sejf czeka na pierwszy wpis'}
            description={entries.length ? 'Spróbuj innej nazwy lub adresu.' : 'Dodaj dane logowania. Zostaną zaszyfrowane przed zapisem w SQLite.'}
          />
        </View>
      )}
    </ScrollView>
    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
      <VaultlyButton label="Generator haseł" variant="secondary" onPress={() => router.push('/(tabs)/generator')} style={{ flex: 1 }} />
      <VaultlyButton label="Dodaj wpis" onPress={() => router.push('/entry/new')} style={{ flex: 1 }} />
    </View>
  </Screen>;
}
