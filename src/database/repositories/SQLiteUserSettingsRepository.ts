import type { SQLiteDatabase } from 'expo-sqlite';

const BIOMETRICS_ENABLED_KEY = 'biometrics_enabled';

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
}
