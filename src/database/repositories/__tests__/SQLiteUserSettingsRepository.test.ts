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

  it('reads and persists the automatic lock duration in the user settings table', async () => {
    const db = {
      getFirstAsync: jest.fn(async () => ({ value: '300' })),
      runAsync: jest.fn(async () => ({ changes: 1, lastInsertRowId: 1 })),
    } as unknown as SQLiteDatabase;
    const repository = new SQLiteUserSettingsRepository(db);

    await expect(repository.getAutoLockSeconds()).resolves.toBe(300);
    await repository.setAutoLockSeconds(0);

    expect(db.getFirstAsync).toHaveBeenCalledWith(
      'SELECT value FROM settings WHERE key = ?',
      'auto_lock_seconds',
    );
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO settings (key, value, updated_at)'),
      'auto_lock_seconds',
      '0',
      expect.any(Number),
    );
  });

  it('rejects unsupported automatic lock durations', async () => {
    const db = {
      getFirstAsync: jest.fn(async () => ({ value: '120' })),
    } as unknown as SQLiteDatabase;

    await expect(new SQLiteUserSettingsRepository(db).getAutoLockSeconds())
      .rejects.toThrow('Zapisany czas automatycznej blokady jest nieprawidłowy.');
  });

  it('reads and persists the theme and clipboard clearing preferences', async () => {
    const db = {
      getFirstAsync: jest.fn()
        .mockResolvedValueOnce({ value: 'dark' })
        .mockResolvedValueOnce({ value: 'never' }),
      runAsync: jest.fn(async () => ({ changes: 1, lastInsertRowId: 1 })),
    } as unknown as SQLiteDatabase;
    const repository = new SQLiteUserSettingsRepository(db);

    await expect(repository.getTheme()).resolves.toBe('dark');
    await expect(repository.getClipboardClearSeconds()).resolves.toBeNull();
    await repository.setTheme('light');
    await repository.setClipboardClearSeconds(null);

    expect(db.runAsync).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('INSERT INTO settings (key, value, updated_at)'),
      'theme',
      'light',
      expect.any(Number),
    );
    expect(db.runAsync).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('INSERT INTO settings (key, value, updated_at)'),
      'clipboard_clear_seconds',
      'never',
      expect.any(Number),
    );
  });

  it('rejects invalid theme and clipboard preference values', async () => {
    const db = {
      getFirstAsync: jest.fn()
        .mockResolvedValueOnce({ value: 'sepia' })
        .mockResolvedValueOnce({ value: '120' }),
    } as unknown as SQLiteDatabase;
    const repository = new SQLiteUserSettingsRepository(db);

    await expect(repository.getTheme()).rejects.toThrow('Zapisany motyw jest nieprawidłowy.');
    await expect(repository.getClipboardClearSeconds())
      .rejects.toThrow('Zapisany czas czyszczenia schowka jest nieprawidłowy.');
  });
});
