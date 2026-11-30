import { useEffect, useState, type PropsWithChildren } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { Screen, VaultlyButton } from '@/components/ui';
import { SQLiteUserSettingsRepository } from '@/database/repositories/SQLiteUserSettingsRepository';
import { useSettingsStore } from '@/store/settingsStore';
import { useTheme } from '@/theme/theme';
import { DEFAULT_SWIPE_ACTIONS, type AutoLockSeconds, type ClipboardClearSeconds } from '@/types/Settings';
import type { ThemePreference } from '@/theme/theme';
import { databaseCipherService, preAuthThemeService } from '@/services/container';
import { useAuthStore } from '@/store/authStore';

const DEFAULT_AUTO_LOCK_SECONDS: AutoLockSeconds = 30;
const DEFAULT_CLIPBOARD_CLEAR_SECONDS: ClipboardClearSeconds = 30;
const DEFAULT_THEME: ThemePreference = 'system';

export function UserSettingsBootstrap({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const setTheme = useSettingsStore((state) => state.setTheme);
  const setAutoLockSeconds = useSettingsStore((state) => state.setAutoLockSeconds);
  const setClipboardClearSeconds = useSettingsStore((state) => state.setClipboardClearSeconds);
  const setSwipeActions = useSettingsStore((state) => state.setSwipeActions);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const authStatus = useAuthStore((state) => state.status);
  const { colors, spacing, typography } = useTheme();

  useEffect(() => {
    let active = true;
    if (!databaseCipherService.isKeyed(db)) {
      void Promise.resolve().then(() => {
        if (!active) return;
        preAuthThemeService.get()
          .then((theme) => {
            if (!active) return;
            setTheme(theme);
          })
          .catch(() => {
            if (!active) return;
            setTheme(DEFAULT_THEME);
          });
        setAutoLockSeconds(DEFAULT_AUTO_LOCK_SECONDS);
        setClipboardClearSeconds(DEFAULT_CLIPBOARD_CLEAR_SECONDS);
        setSwipeActions(DEFAULT_SWIPE_ACTIONS);
        setError(null);
        setReady(true);
      });
      return () => { active = false; };
    }
    const userSettings = new SQLiteUserSettingsRepository(db);

    Promise.all([
      userSettings.getTheme(),
      userSettings.getAutoLockSeconds(),
      userSettings.getClipboardClearSeconds(),
      userSettings.getSwipeActions(),
    ])
      .then(async ([savedTheme, savedSeconds, savedClipboardSeconds, savedSwipeActions]) => {
        const theme = savedTheme ?? DEFAULT_THEME;
        const seconds = savedSeconds ?? DEFAULT_AUTO_LOCK_SECONDS;
        const clipboardSeconds = savedClipboardSeconds === undefined
          ? DEFAULT_CLIPBOARD_CLEAR_SECONDS
          : savedClipboardSeconds;
        const swipeActions = {
          left: savedSwipeActions.left ?? DEFAULT_SWIPE_ACTIONS.left,
          right: savedSwipeActions.right ?? DEFAULT_SWIPE_ACTIONS.right,
        };
        if (savedTheme === null) await userSettings.setTheme(theme);
        if (savedSeconds === null) await userSettings.setAutoLockSeconds(seconds);
        if (savedClipboardSeconds === undefined) {
          await userSettings.setClipboardClearSeconds(clipboardSeconds);
        }
        if (savedSwipeActions.left === null || savedSwipeActions.right === null) {
          await userSettings.setSwipeActions(swipeActions);
        }
        if (!active) return;
        setTheme(theme);
        void preAuthThemeService.set(theme).catch(() => undefined);
        setAutoLockSeconds(seconds);
        setClipboardClearSeconds(clipboardSeconds);
        setSwipeActions(swipeActions);
        setError(null);
        setReady(true);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        if (reason instanceof Error && /no such table:\s*settings/i.test(reason.message)) {
          setTheme(DEFAULT_THEME);
          void preAuthThemeService.set(DEFAULT_THEME).catch(() => undefined);
          setAutoLockSeconds(DEFAULT_AUTO_LOCK_SECONDS);
          setClipboardClearSeconds(DEFAULT_CLIPBOARD_CLEAR_SECONDS);
          setSwipeActions(DEFAULT_SWIPE_ACTIONS);
          setError(null);
          setReady(true);
          return;
        }
        setError(reason instanceof Error ? reason.message : 'Nieznany błąd odczytu ustawień.');
      });

    return () => { active = false; };
  }, [attempt, authStatus, db, setAutoLockSeconds, setClipboardClearSeconds, setSwipeActions, setTheme]);

  if (ready) return children;

  return <Screen contentStyle={{ justifyContent: 'center', gap: spacing.md }}>
    <View style={{ gap: spacing.sm }}>
      <Text style={[typography.heading, { color: colors.textPrimary }]}>
        {error ? 'Nie można odczytać ustawień sejfu' : 'Wczytywanie ustawień…'}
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
