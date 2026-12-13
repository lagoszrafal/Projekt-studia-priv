import { useEffect } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import { Screen, VaultlyButton } from '@/components/ui';
import { useAuthStore } from '@/store/authStore';
import { useTheme } from '@/theme/theme';

export default function AutofillSaveScreen() {
  const params = useLocalSearchParams<{ autofillSaveId?: string | string[] }>();
  const autofillSaveId = Array.isArray(params.autofillSaveId)
    ? params.autofillSaveId[0]
    : params.autofillSaveId;
  const status = useAuthStore((state) => state.status);
  const { colors, spacing, typography } = useTheme();

  useEffect(() => {
    if (!autofillSaveId) return;
    router.replace(status === 'UNLOCKED'
      ? { pathname: '/entry/new', params: { autofillSaveId } }
      : { pathname: '/unlock', params: { autofillSaveId } });
  }, [autofillSaveId, status]);

  if (!autofillSaveId) {
    return <Screen contentStyle={{ justifyContent: 'center', gap: spacing.lg }}>
      <Text accessibilityRole="alert" style={[typography.body, { color: colors.danger, textAlign: 'center' }]}>
        Nieprawidłowe żądanie zapisu z Android Autofill.
      </Text>
      <VaultlyButton label="Wróć do sejfu" variant="secondary" onPress={() => router.replace('/(tabs)/vault')} />
    </Screen>;
  }

  return null;
}
