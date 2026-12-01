import { getInfoAsync } from 'expo-file-system/legacy';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { SecureStorageService } from '@/security/SecureStorageService';
import type { KdfMetadata, SecretKey } from '@/crypto/types';
import { DatabaseCipherService, LegacyDatabaseUnsupportedError } from '../DatabaseCipherService';

let mockDatabaseFileSize = 0;
let mockCipherAvailable = true;
let mockProbeAcceptedKey: string | null = null;

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(async (uri: string) => ({
    exists: uri.startsWith('file://'),
    size: mockDatabaseFileSize,
  })),
}));

jest.mock('expo-sqlite', () => {
  const actual = jest.requireActual('expo-sqlite');
  return {
    ...actual,
    openDatabaseAsync: jest.fn(async () => {
      let key: string | null = null;
      return {
        execAsync: jest.fn(async (sql: string) => {
          const match = /PRAGMA key = "x'([0-9a-f]+)'";/i.exec(sql);
          if (match) key = match[1] ?? null;
        }),
        getFirstAsync: jest.fn(async (sql: string) => {
          if (sql === 'PRAGMA cipher_version') {
            return mockCipherAvailable ? { cipher_version: '4.7.0' } : null;
          }
          if (sql.includes('sqlite_master') && mockProbeAcceptedKey && key !== mockProbeAcceptedKey) {
            throw new Error('file is not a database');
          }
          return { count: 0 };
        }),
        closeAsync: jest.fn(async () => {}),
      };
    }),
  };
});

const kdf: KdfMetadata = {
  algorithm: 'argon2id',
  version: 1,
  salt: '0102030405060708090a0b0c0d0e0f10',
  memoryCost: 65_536,
  iterations: 3,
  parallelism: 1,
};

function createDb(cipherAvailable = true, databasePath = 'file:///cache/vaultly.db') {
  mockCipherAvailable = cipherAvailable;
  const calls: string[] = [];
  const db = {
    databasePath,
    execAsync: jest.fn(async (sql: string) => { calls.push(sql); }),
    getFirstAsync: jest.fn(async (sql: string) => {
      calls.push(sql);
      if (sql === 'PRAGMA cipher_version') {
        return cipherAvailable ? { cipher_version: '4.7.0' } : null;
      }
      if (sql === 'PRAGMA wal_checkpoint(TRUNCATE)') return { busy: 0 };
      if (sql.includes('sqlite_master')) return { count: 0 };
      return { version: 2 };
    }),
  } as unknown as SQLiteDatabase;
  return { db, calls };
}

function createStorage(initial?: string) {
  let value = initial ?? null;
  const storage: SecureStorageService = {
    get: jest.fn(async () => value),
    set: jest.fn(async (_key, nextValue) => { value = nextValue; }),
    remove: jest.fn(async () => { value = null; }),
  };
  return { storage, read: () => value };
}

describe('DatabaseCipherService', () => {
  it('opens the same database again after application lock', async () => {
    mockDatabaseFileSize = 4096;
    const state = {
      version: 2,
      status: 'ready',
      kdf,
      vaultExists: true,
    };
    const { storage } = createStorage(JSON.stringify(state));
    const { db, calls } = createDb();
    const service = new DatabaseCipherService(storage);

    await service.initialize(db);
    expect(service.isKeyed(db)).toBe(false);

    await service.openWithKey(db, { bytes: new Uint8Array(32).fill(0xab) });
    expect(service.isKeyed(db)).toBe(true);
    expect(calls).toContain(`PRAGMA key = "x'${'ab'.repeat(32)}'";`);

    service.lockDatabase(db);
    expect(service.isKeyed(db)).toBe(false);

    await service.openWithKey(db, { bytes: new Uint8Array(32).fill(0xab) });
    expect(service.isKeyed(db)).toBe(true);
  });

  it('reapplies the active key before reading encrypted schema pages', async () => {
    mockDatabaseFileSize = 4096;
    const state = {
      version: 2,
      status: 'ready',
      kdf,
      vaultExists: true,
    };
    const { storage } = createStorage(JSON.stringify(state));
    const { db, calls } = createDb();
    const service = new DatabaseCipherService(storage);
    const key = new Uint8Array(32).fill(0xab);

    await service.initialize(db);
    await service.openWithKey(db, { bytes: key });
    const callCountBeforeReapply = calls.length;

    await service.reapplyActiveKey(db);

    expect(calls[callCountBeforeReapply]).toBe(`PRAGMA key = "x'${'ab'.repeat(32)}'";`);
    expect(calls[callCountBeforeReapply + 1]).toBe('PRAGMA cipher_version');
    expect(calls[callCountBeforeReapply + 2]).toBe('SELECT COUNT(*) AS count FROM sqlite_master');
  });

  it('sets the stored key before checking and migrating an encrypted database', async () => {
    const state = {
      version: 1,
      status: 'ready',
      key: 'ab'.repeat(32),
      kdf,
    };
    const { storage } = createStorage(JSON.stringify(state));
    const { db, calls } = createDb();
    const service = new DatabaseCipherService(storage);

    await service.initialize(db);
    expect(calls).toHaveLength(0);
    expect(service.isKeyed(db)).toBe(false);

    await service.openWithKey(db, { bytes: new Uint8Array(32).fill(0xab) });
    expect(calls).toContain(`PRAGMA key = "x'${'ab'.repeat(32)}'";`);
    expect(service.isKeyed(db)).toBe(true);
    expect(calls).toContain('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  });

  it('rotates the database key and replaces the old SecureStore key after reset', async () => {
    const state = {
      version: 1,
      status: 'ready',
      key: 'ab'.repeat(32),
      kdf,
    };
    const { storage, read } = createStorage(JSON.stringify(state));
    const { db, calls } = createDb();
    const service = new DatabaseCipherService(storage);
    const key: SecretKey = { bytes: new Uint8Array(32).fill(0xcd) };
    const nextKdf = { ...kdf, salt: '1112131415161718191a1b1c1d1e1f20' };

    await service.initialize(db);
    await service.openWithKey(db, { bytes: new Uint8Array(32).fill(0xab) });
    await service.beginResetKeyRotation(db, key, nextKdf);
    expect(JSON.parse(read() ?? '{}')).toMatchObject({
      status: 'resetting',
      nextKey: 'cd'.repeat(32),
      nextKdf,
      vaultExists: true,
    });

    await service.completeResetKeyRotation(db);

    expect(calls).toContain(`PRAGMA rekey = "x'${'cd'.repeat(32)}'";`);
    expect(JSON.parse(read() ?? '{}')).toEqual({
      version: 2,
      status: 'ready',
      kdf: nextKdf,
      vaultExists: false,
    });
  });

  it('sets the key before accessing schema pages on a fresh database', async () => {
    mockDatabaseFileSize = 0;
    const { storage } = createStorage();
    const { db, calls } = createDb();
    const service = new DatabaseCipherService(storage);
    const key: SecretKey = { bytes: new Uint8Array(32).fill(0xab) };

    await service.initialize(db);
    expect(service.isFreshDatabase(db)).toBe(true);
    expect(calls).toHaveLength(0);

    await service.encryptNewDatabase(db, key, kdf);

    expect(calls[0]).toBe(`PRAGMA key = "x'${'ab'.repeat(32)}'";`);
    expect(calls[1]).toBe('PRAGMA cipher_version');
    expect(calls).not.toContain(`PRAGMA rekey = "x'${'ab'.repeat(32)}'";`);
  });

  it('converts the native absolute database path to a file URI when checking whether it is empty', async () => {
    mockDatabaseFileSize = 4096;
    const databasePath = '/data/user/0/com.vaultly.app/files/SQLite/vaultly.db';
    const { storage } = createStorage();
    const { db } = createDb(true, databasePath);
    const service = new DatabaseCipherService(storage);

    await service.initialize(db);

    expect(getInfoAsync).toHaveBeenCalledWith(`file://${databasePath}`);
    expect(service.isFreshDatabase(db)).toBe(false);
  });

  it('marks a database without stored cipher state as unsupported without opening it', async () => {
    mockDatabaseFileSize = 4096;
    const { storage } = createStorage();
    const { db, calls } = createDb();
    const service = new DatabaseCipherService(storage);

    await service.initialize(db);

    expect(service.isUnsupportedDatabase(db)).toBe(true);
    expect(calls).toHaveLength(0);
    expect(() => service.assertSupportedDatabase(db)).toThrow(LegacyDatabaseUnsupportedError);
  });

  it('refuses to proceed when the native build does not expose SQLCipher', async () => {
    mockDatabaseFileSize = 0;
    const { storage } = createStorage();
    const { db } = createDb(false);
    const service = new DatabaseCipherService(storage);
    const key: SecretKey = { bytes: new Uint8Array(32).fill(0xab) };

    await service.initialize(db);
    await expect(service.encryptNewDatabase(db, key, kdf)).rejects.toThrow('SQLCipher nie jest dostępny');
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('clears an interrupted pending key when the database is still empty and SQLCipher is unavailable', async () => {
    mockDatabaseFileSize = 0;
    const pendingState = {
      version: 1,
      status: 'pending',
      key: 'ab'.repeat(32),
      kdf,
    };
    const { storage } = createStorage(JSON.stringify(pendingState));
    const { db } = createDb(false);
    const service = new DatabaseCipherService(storage);

    await service.initialize(db);

    expect(storage.remove).toHaveBeenCalledWith('vaultly.database-cipher.v1');
    expect(service.isFreshDatabase(db)).toBe(true);
  });

  it('recovers a reset that already rekeyed the database before app shutdown', async () => {
    mockDatabaseFileSize = 4096;
    const state = {
      version: 2,
      status: 'resetting',
      kdf,
      nextKey: 'cd'.repeat(32),
      nextKdf: { ...kdf, salt: '1112131415161718191a1b1c1d1e1f20' },
    };
    const { storage, read } = createStorage(JSON.stringify(state));
    const { db, calls } = createDb();
    const service = new DatabaseCipherService(storage);
    mockProbeAcceptedKey = state.nextKey;

    await service.initialize(db);

    expect(calls).toContain(`PRAGMA key = "x'${state.nextKey}'";`);
    expect(service.isKeyed(db)).toBe(true);
    expect(JSON.parse(read() ?? '{}')).toMatchObject({
      status: 'ready',
      kdf: state.nextKdf,
    });
  });

  it('finishes a reset interrupted before the database key was changed', async () => {
    mockDatabaseFileSize = 4096;
    const state = {
      version: 1,
      status: 'resetting',
      key: 'ab'.repeat(32),
      kdf,
      nextKey: 'cd'.repeat(32),
      nextKdf: { ...kdf, salt: '1112131415161718191a1b1c1d1e1f20' },
    };
    const { storage, read } = createStorage(JSON.stringify(state));
    const { db, calls } = createDb();
    const service = new DatabaseCipherService(storage);
    mockProbeAcceptedKey = state.nextKey;

    await service.initialize(db);

    expect(calls).toContain(`PRAGMA key = "x'${state.nextKey}'";`);
    expect(JSON.parse(read() ?? '{}')).toMatchObject({
      status: 'ready',
      kdf: state.nextKdf,
      vaultExists: false,
    });
  });

  it('uses the old key and finishes rekeying when reset stopped before rekey', async () => {
    mockDatabaseFileSize = 4096;
    const state = {
      version: 2,
      status: 'resetting',
      key: 'ab'.repeat(32),
      kdf,
      nextKey: 'cd'.repeat(32),
      nextKdf: { ...kdf, salt: '1112131415161718191a1b1c1d1e1f20' },
    };
    const { storage, read } = createStorage(JSON.stringify(state));
    const { db, calls } = createDb();
    const service = new DatabaseCipherService(storage);
    mockProbeAcceptedKey = state.key;

    await service.initialize(db);

    expect(calls).toContain(`PRAGMA key = "x'${state.key}'";`);
    expect(calls).toContain(`PRAGMA rekey = "x'${state.nextKey}'";`);
    expect(JSON.parse(read() ?? '{}')).toMatchObject({
      status: 'ready',
      kdf: state.nextKdf,
      vaultExists: false,
    });
  });

  it('preserves vaultExists when reset recovery finds existing vault metadata', async () => {
    mockDatabaseFileSize = 4096;
    const state = {
      version: 2,
      status: 'resetting',
      key: 'ab'.repeat(32),
      kdf,
      nextKey: 'cd'.repeat(32),
      nextKdf: { ...kdf, salt: '1112131415161718191a1b1c1d1e1f20' },
    };
    const { storage, read } = createStorage(JSON.stringify(state));
    const { db, calls } = createDb();
    db.getFirstAsync = jest.fn(async (sql: string) => {
      calls.push(sql);
      if (sql.includes("name = 'vault_metadata'")) return { name: 'vault_metadata' };
      if (sql.includes('COUNT(*) AS count FROM vault_metadata')) return { count: 1 };
      if (sql === 'PRAGMA cipher_version') return { cipher_version: '4.7.0' };
      if (sql === 'PRAGMA wal_checkpoint(TRUNCATE)') return { busy: 0 };
      return { count: 0 };
    }) as SQLiteDatabase['getFirstAsync'];
    db.withTransactionAsync = jest.fn(async (operation: () => Promise<void>) => operation());
    db.runAsync = jest.fn(async () => ({ changes: 1, lastInsertRowId: 1 }));
    const service = new DatabaseCipherService(storage);
    mockProbeAcceptedKey = state.key;

    await service.initialize(db);

    expect(calls).toContain(`PRAGMA rekey = "x'${state.nextKey}'";`);
    expect(JSON.parse(read() ?? '{}')).toMatchObject({
      status: 'ready',
      kdf: state.nextKdf,
      vaultExists: true,
    });
  });
});
