import type { SQLiteDatabase } from 'expo-sqlite';
import type { AutoLockSeconds, ClipboardClearSeconds } from '@/types/Settings';
import type { ThemePreference } from '@/theme/theme';

const BIOMETRICS_ENABLED_KEY = 'biometrics_enabled';
const AUTO_LOCK_SECONDS_KEY = 'auto_lock_seconds';
const CLIPBOARD_CLEAR_SECONDS_KEY = 'clipboard_clear_seconds';
const THEME_KEY = 'theme';
const AUTO_LOCK_SECONDS_VALUES: readonly AutoLockSeconds[] = [0, 30, 60, 300, 900];
const CLIPBOARD_CLEAR_SECONDS_VALUES: readonly Exclude<ClipboardClearSeconds, null>[] = [30, 60, 90];
const THEME_VALUES: readonly ThemePreference[] = ['system', 'light', 'dark'];

export class SQLiteUserSettingsRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async getBiometricsEnabled(): Promise<boolean | null> {
    const row = await this.db.getFirstAsync<{ value: string }>(
      'SELECT value FROM settings WHERE key = ?',
      BIOMETRICS_ENABLED_KEY,
    );
    if (!row) return null;
    if (row.value === 'true') return true;
    if (row.value === 'false') return false;
    throw new Error('Zapisane ustawienie biometrii jest nieprawidłowe.');
  }

  async setBiometricsEnabled(enabled: boolean): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      BIOMETRICS_ENABLED_KEY,
      String(enabled),
      Date.now(),
    );
  }

  async getAutoLockSeconds(): Promise<AutoLockSeconds | null> {
    const row = await this.db.getFirstAsync<{ value: string }>(
      'SELECT value FROM settings WHERE key = ?',
      AUTO_LOCK_SECONDS_KEY,
    );
    if (!row) return null;
    const savedSeconds = AUTO_LOCK_SECONDS_VALUES.find((allowed) => String(allowed) === row.value);
    if (savedSeconds === undefined) throw new Error('Zapisany czas automatycznej blokady jest nieprawidłowy.');
    return savedSeconds;
  }

  async setAutoLockSeconds(seconds: AutoLockSeconds): Promise<void> {
    if (!AUTO_LOCK_SECONDS_VALUES.includes(seconds)) {
      throw new Error('Nieprawidłowy czas automatycznej blokady.');
    }
    await this.db.runAsync(
      `INSERT INTO settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      AUTO_LOCK_SECONDS_KEY,
      String(seconds),
      Date.now(),
    );
  }

  async getClipboardClearSeconds(): Promise<ClipboardClearSeconds | undefined> {
    const row = await this.db.getFirstAsync<{ value: string }>(
      'SELECT value FROM settings WHERE key = ?',
      CLIPBOARD_CLEAR_SECONDS_KEY,
    );
    if (!row) return undefined;
    if (row.value === 'never') return null;
    const seconds = CLIPBOARD_CLEAR_SECONDS_VALUES.find((allowed) => String(allowed) === row.value);
    if (seconds === undefined) throw new Error('Zapisany czas czyszczenia schowka jest nieprawidłowy.');
    return seconds;
  }

  async setClipboardClearSeconds(seconds: ClipboardClearSeconds): Promise<void> {
    if (seconds !== null && !CLIPBOARD_CLEAR_SECONDS_VALUES.includes(seconds)) {
      throw new Error('Nieprawidłowy czas czyszczenia schowka.');
    }
    await this.db.runAsync(
      `INSERT INTO settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      CLIPBOARD_CLEAR_SECONDS_KEY,
      seconds === null ? 'never' : String(seconds),
      Date.now(),
    );
  }

  async getTheme(): Promise<ThemePreference | null> {
    const row = await this.db.getFirstAsync<{ value: string }>(
      'SELECT value FROM settings WHERE key = ?',
      THEME_KEY,
    );
    if (!row) return null;
    const theme = THEME_VALUES.find((allowed) => allowed === row.value);
    if (!theme) throw new Error('Zapisany motyw jest nieprawidłowy.');
    return theme;
  }

  async setTheme(theme: ThemePreference): Promise<void> {
    if (!THEME_VALUES.includes(theme)) throw new Error('Nieprawidłowy motyw.');
    await this.db.runAsync(
      `INSERT INTO settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      THEME_KEY,
      theme,
      Date.now(),
    );
  }
}
