import { useEffect } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import { Screen, VaultlyButton } from '@/components/ui';
import { useAuthStore } from '@/store/authStore';
import { useTheme } from '@/theme/theme';

export default function AutofillGenerateScreen() {
  const params = useLocalSearchParams<{
    autofillGenerateId?: string | string[];
    autofillGenerateAttemptId?: string | string[];
  }>();
  const autofillGenerateId = Array.isArray(params.autofillGenerateId)
    ? params.autofillGenerateId[0]
    : params.autofillGenerateId;
  const autofillGenerateAttemptId = Array.isArray(params.autofillGenerateAttemptId)
    ? params.autofillGenerateAttemptId[0]
    : params.autofillGenerateAttemptId;
  const status = useAuthStore((state) => state.status);
  const { colors, spacing, typography } = useTheme();

  useEffect(() => {
    if (!autofillGenerateId) return;
    router.replace(status === 'UNLOCKED'
      ? { pathname: '/entry/new', params: { autofillGenerateId, autofillGenerateAttemptId } }
      : { pathname: '/unlock', params: { autofillGenerateId, autofillGenerateAttemptId } });
  }, [autofillGenerateId, autofillGenerateAttemptId, status]);

  if (!autofillGenerateId) {
    return <Screen contentStyle={{ justifyContent: 'center', gap: spacing.lg }}>
      <Text accessibilityRole="alert" style={[typography.body, { color: colors.danger, textAlign: 'center' }]}>
        Nieprawidłowe żądanie generatora hasła z Android Autofill.
      </Text>
      <VaultlyButton label="Wróć do sejfu" variant="secondary" onPress={() => router.replace('/(tabs)/vault')} />
    </Screen>;
  }

  return null;
}
