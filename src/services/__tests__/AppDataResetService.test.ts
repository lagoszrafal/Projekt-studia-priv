import type { SQLiteDatabase } from 'expo-sqlite';
import { AppDataResetService } from '../AppDataResetService';

let mockCachedFiles: { name: string; isFile: boolean }[] = [];
const mockDeletedFileNames: string[] = [];

jest.mock('expo-file-system', () => {
  class MockFile {
    name: string;
    constructor(fileName: string) { this.name = fileName; }
    delete() { mockDeletedFileNames.push(this.name); }
  }
  class MockDirectory {
    list() {
      return mockCachedFiles.map(({ name, isFile }) => (
        isFile ? new MockFile(name) : { name }
      ));
    }
  }
  return { Directory: MockDirectory, File: MockFile, Paths: { cache: {} } };
});

describe('AppDataResetService', () => {
  beforeEach(() => {
    mockCachedFiles = [];
    mockDeletedFileNames.length = 0;
  });

  it('blokuje sesję, czyści dane, weryfikuje zapis na dysk i rotuje klucz bazy', async () => {
    const calls: string[] = [];
    const transaction = {
      execAsync: jest.fn(async (sql: string) => { calls.push(sql); }),
    };
    const db = {
      execAsync: jest.fn(async (sql: string) => { calls.push(sql); }),
      getFirstAsync: jest.fn(async () => ({ busy: 0 })),
      withExclusiveTransactionAsync: jest.fn(async (operation: (value: typeof transaction) => Promise<void>) => operation(transaction)),
    } as unknown as SQLiteDatabase;
    const biometricVault = { disable: jest.fn(async () => undefined) };
    const session = { lock: jest.fn() };
    const clipboard = { clear: jest.fn(async () => undefined) };
    const random = { bytes: jest.fn((length: number) => new Uint8Array(length).fill(7)) };
    mockCachedFiles = [
      { name: 'vaultly-staging-123.db', isFile: true },
      { name: 'vaultly-staging-123.db-wal', isFile: true },
      { name: 'vaultly-restore-123.db', isFile: true },
      { name: 'vaultly-backup-2026-01.vaultly', isFile: true },
      { name: 'user-document.pdf', isFile: true },
      { name: 'vaultly-staging-123.db-shm', isFile: false },
    ];
    const databaseCipher = {
      beginResetKeyRotation: jest.fn(async () => { calls.push('begin-key-rotation'); }),
      completeResetKeyRotation: jest.fn(async () => { calls.push('complete-key-rotation'); }),
    };

    await new AppDataResetService(db, biometricVault, session, clipboard, random, databaseCipher).reset();

    expect(session.lock).toHaveBeenCalledTimes(1);
    expect(biometricVault.disable).toHaveBeenCalledTimes(1);
    expect(clipboard.clear).toHaveBeenCalledTimes(1);
    expect(random.bytes).toHaveBeenNthCalledWith(1, 32);
    expect(random.bytes).toHaveBeenNthCalledWith(2, 16);
    expect(calls[0]).toBe('begin-key-rotation');
    expect(calls[1]).toBe('PRAGMA secure_delete = ON;');
    expect(calls[2]).toContain('DELETE FROM vault_entries;');
    expect(calls[2]).toContain('DELETE FROM categories;');
    expect(calls[2]).toContain('DELETE FROM settings;');
    expect(calls[2]).toContain('DELETE FROM vault_metadata;');
    expect(calls[3]).toBe('VACUUM;');
    expect(calls[4]).toBe('complete-key-rotation');
    expect(mockDeletedFileNames).toEqual([
      'vaultly-staging-123.db',
      'vaultly-staging-123.db-wal',
      'vaultly-restore-123.db',
      'vaultly-backup-2026-01.vaultly',
    ]);
  });

  it('nie kasuje bazy, jeżeli nie uda się usunąć klucza biometrycznego', async () => {
    const db = {
      execAsync: jest.fn(),
      withExclusiveTransactionAsync: jest.fn(),
    } as unknown as SQLiteDatabase;
    const biometricVault = { disable: jest.fn(async () => { throw new Error('secure storage failure'); }) };
    const session = { lock: jest.fn() };
    const clipboard = { clear: jest.fn(async () => undefined) };
    const random = { bytes: jest.fn((length: number) => new Uint8Array(length).fill(7)) };
    const databaseCipher = {
      beginResetKeyRotation: jest.fn(),
      completeResetKeyRotation: jest.fn(),
    };

    await expect(new AppDataResetService(db, biometricVault, session, clipboard, random, databaseCipher).reset()).rejects.toThrow('secure storage failure');

    expect(session.lock).toHaveBeenCalledTimes(1);
    expect(clipboard.clear).not.toHaveBeenCalled();
    expect(db.withExclusiveTransactionAsync).not.toHaveBeenCalled();
  });

  it('does not report success or finalize key rotation when secure cleanup fails', async () => {
    const transaction = { execAsync: jest.fn(async () => undefined) };
    const db = {
      execAsync: jest.fn(async (sql: string) => {
        if (sql === 'VACUUM;') throw new Error('vacuum failure');
      }),
      getFirstAsync: jest.fn(async () => ({ busy: 0 })),
      withExclusiveTransactionAsync: jest.fn(async (operation: (value: typeof transaction) => Promise<void>) => operation(transaction)),
    } as unknown as SQLiteDatabase;
    const databaseCipher = {
      beginResetKeyRotation: jest.fn(async () => undefined),
      completeResetKeyRotation: jest.fn(async () => undefined),
    };
    const service = new AppDataResetService(
      db,
      { disable: jest.fn(async () => undefined) },
      { lock: jest.fn() },
      { clear: jest.fn(async () => undefined) },
      { bytes: (length) => new Uint8Array(length).fill(7) },
      databaseCipher,
    );

    await expect(service.reset()).rejects.toThrow('vacuum failure');
    expect(databaseCipher.beginResetKeyRotation).toHaveBeenCalledTimes(1);
    expect(databaseCipher.completeResetKeyRotation).not.toHaveBeenCalled();
  });
});
