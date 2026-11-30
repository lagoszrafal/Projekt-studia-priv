import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { BrandMark, Screen, VaultlyButton } from '@/components/ui';
import { useAuthStore } from '@/store/authStore';
import { useTheme } from '@/theme/theme';
import { useSQLiteContext } from 'expo-sqlite';
import { createVaultService } from '@/services/container';
import { useVaultStore } from '@/store/vaultStore';
import { useState } from 'react';

export default function CompleteScreen() {
  const markUnlocked = useAuthStore((state) => state.unlock);
  const db = useSQLiteContext();
  const setEntries = useVaultStore((state) => state.setEntries);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { colors, spacing, typography } = useTheme();
  const finish = async () => {
    setLoading(true);
    setError(null);
    try {
      setEntries(await createVaultService(db).getAll());
      markUnlocked();
      router.dismissAll();
      router.replace('/(tabs)/vault');
    } catch {
      setError('Nie udało się odczytać nowo utworzonego sejfu. Spróbuj ponownie.');
    } finally {
      setLoading(false);
    }
  };
  return <Screen contentStyle={{ alignItems: 'center', justifyContent: 'center', gap: spacing.xl }}>
    <BrandMark compact />
    <View style={{ gap: spacing.sm }}><Text style={[typography.title, { color: colors.textPrimary, textAlign: 'center' }]}>Twój sejf jest gotowy</Text><Text style={[typography.body, { color: colors.textSecondary, textAlign: 'center' }]}>Klucz sejfu został zaszyfrowany kluczem wyprowadzonym z hasła głównego.</Text></View>
    {error ? <Text accessibilityRole="alert" style={[typography.caption, { color: colors.danger, textAlign: 'center' }]}>{error}</Text> : null}
    <VaultlyButton label="Przejdź do sejfu" loading={loading} onPress={() => { void finish(); }} style={{ alignSelf: 'stretch' }} />
  </Screen>;
}
