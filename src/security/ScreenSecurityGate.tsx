import { useEffect, useState, type PropsWithChildren } from 'react';
import { Platform, Text, View } from 'react-native';
import * as ScreenCapture from 'expo-screen-capture';
import { Screen, VaultlyButton } from '@/components/ui';
import { useTheme } from '@/theme/theme';

export function ScreenSecurityGate({ children }: PropsWithChildren) {
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { colors, spacing, typography } = useTheme();

  useEffect(() => {
    let active = true;

    async function enableProtection() {
      try {
        if (Platform.OS === 'ios') {
          //await ScreenCapture.enableAppSwitcherProtectionAsync(0.8);
        } else if (Platform.OS === 'android') {
          //await ScreenCapture.preventScreenCaptureAsync('vaultly-global');
        } else {
          throw new Error('Ochrona ekranu jest dostępna tylko na iOS i Androidzie.');
        }
        if (active) {
          setError(null);
          setReady(true);
        }
      } catch (reason) {
        if (active) {
          setError(reason instanceof Error ? reason.message : 'Nieznany błąd inicjalizacji ochrony ekranu.');
        }
      }
    }

    void enableProtection();
    return () => { active = false; };
  }, [attempt]);

  if (ready) return children;

  return <Screen contentStyle={{ justifyContent: 'center', gap: spacing.md }}>
    <View style={{ gap: spacing.sm }}>
      <Text style={[typography.heading, { color: colors.textPrimary }]}>
        {error ? 'Nie można zabezpieczyć ekranu' : 'Zabezpieczanie ekranu…'}
      </Text>
      {error ? (
        <Text accessibilityRole="alert" style={[typography.body, { color: colors.textSecondary }]}>
          {error}
        </Text>
      ) : null}
    </View>
    {error ? <VaultlyButton label="Spróbuj ponownie" onPress={() => setAttempt((value) => value + 1)} /> : null}
  </Screen>;
}
