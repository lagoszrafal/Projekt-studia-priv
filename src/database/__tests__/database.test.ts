import type { SQLiteDatabase } from 'expo-sqlite';
import { migrateDatabase } from '../database';

describe('migrateDatabase', () => {
  it('runs schema migrations inside transactions on the already-keyed connection', async () => {
    const db = {
      execAsync: jest.fn(async () => undefined),
      getFirstAsync: jest.fn(async () => ({ version: 0 })),
      runAsync: jest.fn(async () => ({ changes: 1, lastInsertRowId: 1 })),
      withTransactionAsync: jest.fn(async (operation: () => Promise<void>) => operation()),
      withExclusiveTransactionAsync: jest.fn(),
    } as unknown as SQLiteDatabase;

    await migrateDatabase(db);

    expect(db.withTransactionAsync).toHaveBeenCalledTimes(2);
    expect(db.withExclusiveTransactionAsync).not.toHaveBeenCalled();
    expect(db.runAsync).toHaveBeenNthCalledWith(
      1,
      'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)',
      1,
      expect.any(Number),
    );
    expect(db.runAsync).toHaveBeenNthCalledWith(
      2,
      'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)',
      2,
      expect.any(Number),
    );
  });
});
