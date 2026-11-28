import type { SQLiteDatabase } from 'expo-sqlite';
import { SQLiteUserSettingsRepository } from '../SQLiteUserSettingsRepository';

describe('SQLiteUserSettingsRepository', () => {
  it('reads and persists the biometric preference in the user settings table', async () => {
    const db = {
      getFirstAsync: jest.fn(async () => ({ value: 'true' })),
      runAsync: jest.fn(async () => ({ changes: 1, lastInsertRowId: 1 })),
    } as unknown as SQLiteDatabase;
    const repository = new SQLiteUserSettingsRepository(db);

    await expect(repository.getBiometricsEnabled()).resolves.toBe(true);
    await repository.setBiometricsEnabled(false);

    expect(db.getFirstAsync).toHaveBeenCalledWith(
      'SELECT value FROM settings WHERE key = ?',
      'biometrics_enabled',
    );
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO settings (key, value, updated_at)'),
      'biometrics_enabled',
      'false',
      expect.any(Number),
    );
  });

  it('returns null when the preference has not yet been saved', async () => {
    const db = {
      getFirstAsync: jest.fn(async () => null),
    } as unknown as SQLiteDatabase;

    await expect(new SQLiteUserSettingsRepository(db).getBiometricsEnabled()).resolves.toBeNull();
  });

  it('rejects invalid stored values instead of silently choosing a preference', async () => {
    const db = {
      getFirstAsync: jest.fn(async () => ({ value: 'yes' })),
    } as unknown as SQLiteDatabase;

    await expect(new SQLiteUserSettingsRepository(db).getBiometricsEnabled())
      .rejects.toThrow('Zapisane ustawienie biometrii jest nieprawidłowe.');
  });
});
