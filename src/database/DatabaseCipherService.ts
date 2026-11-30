import * as SQLite from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';
import { getInfoAsync } from 'expo-file-system/legacy';
import type { KdfMetadata, SecretKey } from '@/crypto/types';
import { bytesToHex, hexToBytes } from '@/utils/hex';
import type { SecureStorageService } from '@/security/SecureStorageService';
import { migrateDatabase } from './database';
import { DATABASE_NAME } from './schema';

const DATABASE_CIPHER_STATE_KEY = 'vaultly.database-cipher.v1';

type DatabaseCipherState = {
  version: 1 | 2;
  status: 'pending' | 'migrating' | 'ready' | 'resetting';
  key?: string;
  kdf: KdfMetadata;
  nextKey?: string;
  nextKdf?: KdfMetadata;
  vaultExists?: boolean;
};

export class LegacyDatabaseUnsupportedError extends Error {
  constructor() {
    super('Ta baza nie ma obsługiwanego klucza SQLCipher. Dla ochrony danych plik nie został zmieniony.');
    this.name = 'LegacyDatabaseUnsupportedError';
  }
}

export class DatabaseCipherService {
  private readonly keyedDatabases = new WeakSet<SQLiteDatabase>();
  private readonly freshDatabases = new WeakSet<SQLiteDatabase>();
  private readonly unsupportedDatabases = new WeakSet<SQLiteDatabase>();
  private readonly lockedDatabases = new WeakSet<SQLiteDatabase>();
  private readonly activeKeys = new WeakMap<SQLiteDatabase, string>();

  constructor(private readonly storage: SecureStorageService) {}

  async initialize(db: SQLiteDatabase): Promise<void> {
    this.assertSupportedPlatform();
    const state = await this.getState();
    if (state?.status === 'resetting') {
      await this.recoverReset(db, state);
      await migrateDatabase(db);
      return;
    }
    if (state?.status === 'ready') {
      this.lockedDatabases.add(db);
      return;
    }

    if (await this.isDatabaseFileEmpty(db)) {
      if (state) {
        if (!(await this.hasSQLCipher())) {
          await this.storage.remove(DATABASE_CIPHER_STATE_KEY);
          this.freshDatabases.add(db);
          return;
        }
        this.freshDatabases.add(db);
      } else {
        this.freshDatabases.add(db);
      }
    } else if (!state) {
      this.unsupportedDatabases.add(db);
    }
  }

  isFreshDatabase(db: SQLiteDatabase): boolean {
    return this.freshDatabases.has(db);
  }

  isUnsupportedDatabase(db: SQLiteDatabase): boolean {
    return this.unsupportedDatabases.has(db);
  }

  assertSupportedDatabase(db: SQLiteDatabase): void {
    if (this.unsupportedDatabases.has(db) ||
      (!this.keyedDatabases.has(db) && !this.freshDatabases.has(db))) {
      throw new LegacyDatabaseUnsupportedError();
    }
  }

  private async isDatabaseFileEmpty(db: SQLiteDatabase): Promise<boolean> {
    const databaseFileUri = db.databasePath.startsWith('file://')
      ? db.databasePath
      : `file://${db.databasePath}`;
    const info = await getInfoAsync(databaseFileUri);
    if (!info.exists) return true;
    if (typeof info.size !== 'number') {
      throw new Error('Nie można ustalić stanu lokalnej bazy danych.');
    }
    return info.size === 0;
  }

  async getState(): Promise<DatabaseCipherState | null> {
    const value = await this.storage.get(DATABASE_CIPHER_STATE_KEY);
    if (!value) return null;

    try {
      const state = JSON.parse(value) as DatabaseCipherState;
      if (
        (state.version !== 1 && state.version !== 2) ||
        (state.version === 1 && !/^[0-9a-f]{64}$/i.test(state.key ?? '')) ||
        !isKdfMetadata(state.kdf) ||
        !['pending', 'migrating', 'ready', 'resetting'].includes(state.status) ||
        (state.status === 'resetting' &&
          (!/^[0-9a-f]{64}$/i.test(state.nextKey ?? '') || !isKdfMetadata(state.nextKdf)))
      ) {
        throw new Error('Nieprawidłowe metadane klucza bazy.');
      }
      return state;
    } catch (error) {
      throw new Error(
        error instanceof Error ? `Nie można odczytać klucza bazy: ${error.message}` : 'Nie można odczytać klucza bazy.',
      );
    }
  }

  isKeyed(db: SQLiteDatabase): boolean {
    return this.keyedDatabases.has(db);
  }

  async reapplyActiveKey(db: SQLiteDatabase): Promise<void> {
    this.assertSupportedPlatform();
    if (!this.keyedDatabases.has(db) || this.lockedDatabases.has(db)) {
      throw new LegacyDatabaseUnsupportedError();
    }
    const activeKey = this.activeKeys.get(db);
    if (!activeKey) {
      throw new LegacyDatabaseUnsupportedError();
    }
    try {
      await db.getFirstAsync('SELECT 1 FROM sqlite_master LIMIT 1');
      await this.verifyKey(db);
      return;
    } catch {
      // Połączenie wymaga ponownego zaaplikowania klucza SQLCipher.
    }
    await this.applyKey(db, activeKey);
    await this.verifyKey(db);
  }

  lockDatabase(db: SQLiteDatabase): void {
    this.activeKeys.delete(db);
    this.keyedDatabases.delete(db);
    this.lockedDatabases.add(db);
  }

  assertDatabaseUnlocked(db: SQLiteDatabase): void {
    if (!this.keyedDatabases.has(db)) {
      throw new LegacyDatabaseUnsupportedError();
    }
  }

  async hasStoredVaultState(): Promise<boolean> {
    const state = await this.getState();
    if (!state) return false;
    return state.vaultExists ?? true;
  }

  async activateStoredKey(db: SQLiteDatabase): Promise<void> {
    throw new Error('Klucz SQLCipher można aktywować tylko po pomyślnym odblokowaniu sejfu.');
  }

  async encryptNewDatabase(db: SQLiteDatabase, key: SecretKey, kdf: KdfMetadata): Promise<void> {
    this.assertSupportedPlatform();
    const nextState: DatabaseCipherState = {
      version: 2,
      status: 'pending',
      kdf,
    };
    const canRekey = this.keyedDatabases.has(db);
    const isFresh = this.freshDatabases.has(db);
    if (!canRekey && !isFresh) {
      throw new Error('Nie można zaszyfrować istniejącej bazy bez jej wcześniejszej migracji.');
    }
    if (!(await this.hasSQLCipher())) {
      throw new Error('SQLCipher nie jest dostępny. Przebuduj aplikację z obsługą SQLCipher.');
    }
    await this.storeState(nextState);
    if (canRekey) {
      await this.rekey(db, bytesToHex(key.bytes));
    } else {
      await this.applyKey(db, bytesToHex(key.bytes));
      this.freshDatabases.delete(db);
    }
    await this.verifyKey(db);
    this.keyedDatabases.add(db);
    this.activeKeys.set(db, bytesToHex(key.bytes));
    await migrateDatabase(db);
    await this.storeState({ ...nextState, status: 'ready' });
  }

  async openWithKey(db: SQLiteDatabase, key: SecretKey): Promise<void> {
    this.assertSupportedPlatform();
    const keyHex = bytesToHex(key.bytes);
    await this.applyKey(db, keyHex);
    await this.verifyKey(db);
    this.keyedDatabases.add(db);
    this.activeKeys.set(db, keyHex);
    this.lockedDatabases.delete(db);
    await migrateDatabase(db);
  }

  async openWithKeyHex(db: SQLiteDatabase, keyHex: string): Promise<void> {
    if (!/^[0-9a-f]{64}$/i.test(keyHex)) {
      throw new Error('Nieprawidłowy klucz SQLCipher.');
    }
    await this.openWithKey(db, { bytes: hexToBytes(keyHex) });
  }

  async restoreDatabase(
    db: SQLiteDatabase,
    backup: SQLiteDatabase,
    key: SecretKey,
    kdf: KdfMetadata,
  ): Promise<void> {
    this.assertSupportedPlatform();
    const state: DatabaseCipherState = {
      version: 2,
      status: 'pending',
      kdf,
    };
    const canRekey = this.keyedDatabases.has(db);
    const isFresh = this.freshDatabases.has(db);
    if (!canRekey && !isFresh) {
      throw new Error('Nie można zaszyfrować istniejącej bazy bez jej wcześniejszej migracji.');
    }
    if (!(await this.hasSQLCipher())) {
      throw new Error('SQLCipher nie jest dostępny. Przebuduj aplikację z obsługą SQLCipher.');
    }
    await this.storeState(state);
    if (canRekey) {
      await this.rekey(db, bytesToHex(key.bytes));
    } else {
      await this.applyKey(db, bytesToHex(key.bytes));
      this.freshDatabases.delete(db);
    }
    await this.verifyKey(db);
    this.keyedDatabases.add(db);
    this.activeKeys.set(db, bytesToHex(key.bytes));
    await db.execAsync('PRAGMA journal_mode = DELETE;');
    await SQLite.backupDatabaseAsync({ sourceDatabase: backup, destDatabase: db });
    await this.verifyKey(db);
    await migrateDatabase(db);
    await this.storeState({ ...state, status: 'ready', vaultExists: true });
  }

  async beginResetKeyRotation(db: SQLiteDatabase, key: SecretKey, kdf: KdfMetadata): Promise<void> {
    if (!this.keyedDatabases.has(db)) {
      throw new Error('Nie można zresetować nieotwartej bazy danych.');
    }
    const state = await this.getState();
    if (!state || state.status !== 'ready') {
      throw new Error('Nie można zresetować bazy, która nie jest gotowa.');
    }
    await this.storeState({
      version: 2,
      status: 'resetting',
      kdf: state.kdf,
      nextKey: bytesToHex(key.bytes),
      nextKdf: kdf,
      key: this.activeKeys.get(db),
      vaultExists: state.vaultExists ?? true,
    });
  }

  async completeResetKeyRotation(db: SQLiteDatabase): Promise<void> {
    const state = await this.getState();
    if (state?.status !== 'resetting' || !state.nextKey || !state.nextKdf) {
      throw new Error('Brak oczekującej rotacji klucza bazy.');
    }
    await this.rekey(db, state.nextKey);
    await this.verifyKey(db);
    this.keyedDatabases.add(db);
    this.activeKeys.set(db, state.nextKey);
    await this.storeState({
      version: 2,
      status: 'ready',
      kdf: state.nextKdf,
      vaultExists: false,
    });
  }

  async markReady(key: SecretKey, kdf: KdfMetadata): Promise<void> {
    await this.storeState({
      version: 2,
      status: 'ready',
      kdf,
      vaultExists: true,
    });
    // The key remains in memory only for the active database connection.
  }

  getActiveKeyHex(db: SQLiteDatabase): string | null {
    if (!this.keyedDatabases.has(db)) return null;
    return this.activeKeys.get(db) ?? null;
  }

  async getKeyHex(db: SQLiteDatabase): Promise<string> {
    const key = this.activeKeys.get(db);
    if (!key) {
      throw new Error('Baza danych nie jest gotowa do eksportu.');
    }
    return key;
  }

  async getKdfMetadata(): Promise<KdfMetadata> {
    const state = await this.getState();
    if (!state || state.status !== 'ready') {
      throw new Error('Baza danych nie jest gotowa do eksportu.');
    }
    return { ...state.kdf };
  }

  private applyKey(db: SQLiteDatabase, key: string): Promise<void> {
    return db.execAsync(`PRAGMA key = "x'${key}'";`);
  }

  private rekey(db: SQLiteDatabase, key: string): Promise<void> {
    return this.checkpointBeforeRekey(db).then(() => db.execAsync(`PRAGMA rekey = "x'${key}'";`));
  }

  private async checkpointBeforeRekey(db: SQLiteDatabase): Promise<void> {
    const checkpoint = await db.getFirstAsync<{ busy: number }>('PRAGMA wal_checkpoint(TRUNCATE)');
    if (!checkpoint || checkpoint.busy !== 0) {
      throw new Error('Nie można bezpiecznie zaszyfrować bazy: checkpoint WAL jest zajęty.');
    }
  }

  private async verifyKey(db: SQLiteDatabase): Promise<void> {
    const cipher = await db.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version');
    if (!cipher?.cipher_version) {
      throw new Error('SQLCipher nie jest dostępny. Przebuduj aplikację z obsługą SQLCipher.');
    }
    await db.getFirstAsync('SELECT COUNT(*) AS count FROM sqlite_master');
  }

  private async databaseHasVaultMetadata(db: SQLiteDatabase): Promise<boolean> {
    const table = await db.getFirstAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'vault_metadata'",
    );
    if (!table) return false;
    const row = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM vault_metadata WHERE id = 1',
    );
    return row?.count === 1;
  }

  private async hasSQLCipher(): Promise<boolean> {
    const probe = await SQLite.openDatabaseAsync(':memory:');
    try {
      const cipher = await probe.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version');
      return Boolean(cipher?.cipher_version);
    } finally {
      await probe.closeAsync();
    }
  }

  private async recoverReset(db: SQLiteDatabase, state: DatabaseCipherState): Promise<void> {
    if (!(await this.hasSQLCipher()) || !state.nextKey || !state.nextKdf) {
      throw new Error('Nie można odzyskać przerwanego resetu bazy bez SQLCipher.');
    }

    const nextKeyWorks = await this.canOpenWithKey(state.nextKey);
    const oldKeyWorks = !nextKeyWorks && state.key
      ? await this.canOpenWithKey(state.key)
      : false;
    if (!nextKeyWorks && !oldKeyWorks) {
      throw new Error('Nie można odzyskać bazy po przerwanym resecie.');
    }

    const activeKey = nextKeyWorks ? state.nextKey : state.key;
    if (!activeKey) throw new Error('Nie można odzyskać klucza po przerwanym resecie.');
    await this.applyKey(db, activeKey);
    await this.verifyKey(db);
    this.keyedDatabases.add(db);
    this.activeKeys.set(db, activeKey);
    if (oldKeyWorks) {
      await this.rekey(db, state.nextKey);
      await this.verifyKey(db);
      this.activeKeys.set(db, state.nextKey);
    }
    const vaultExists = await this.databaseHasVaultMetadata(db);
    await this.storeState({
      version: 2,
      status: 'ready',
      kdf: state.nextKdf,
      vaultExists,
    });
  }

  private async canOpenWithKey(key: string): Promise<boolean> {
    const probe = await SQLite.openDatabaseAsync(DATABASE_NAME, { useNewConnection: true });
    try {
      await this.applyKey(probe, key);
      await this.verifyKey(probe);
      return true;
    } catch {
      return false;
    } finally {
      await probe.closeAsync();
    }
  }

  private storeState(state: DatabaseCipherState): Promise<void> {
    return this.storage.set(DATABASE_CIPHER_STATE_KEY, JSON.stringify(state));
  }

  private assertSupportedPlatform(): void {
    if (Platform.OS === 'web') {
      throw new Error('Szyfrowanie SQLCipher jest dostępne tylko w natywnych wersjach iOS i Android.');
    }
  }
}

function isKdfMetadata(value: KdfMetadata | undefined): value is KdfMetadata {
  return Boolean(
    value &&
      value.algorithm === 'argon2id' &&
      value.version === 1 &&
      /^(?:[0-9a-f]{2})+$/i.test(value.salt) &&
      value.memoryCost > 0 &&
      value.iterations > 0 &&
      value.parallelism > 0,
  );
}
