import * as SQLite from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';
import { getInfoAsync } from 'expo-file-system/legacy';
import type { KdfMetadata, SecretKey } from '@/crypto/types';
import { bytesToHex } from '@/utils/hex';
import type { SecureStorageService } from '@/security/SecureStorageService';
import { migrateDatabase } from './database';
import { DATABASE_NAME } from './schema';

const DATABASE_CIPHER_STATE_KEY = 'vaultly.database-cipher.v1';

type DatabaseCipherState = {
  version: 1;
  status: 'pending' | 'migrating' | 'ready' | 'resetting';
  key: string;
  kdf: KdfMetadata;
  nextKey?: string;
  nextKdf?: KdfMetadata;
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
      await this.applyKey(db, state.key);
      await this.verifyKey(db);
      this.keyedDatabases.add(db);
      await migrateDatabase(db);
      return;
    }

    if (await this.isDatabaseFileEmpty(db)) {
      if (state) {
        if (!(await this.hasSQLCipher())) {
          await this.storage.remove(DATABASE_CIPHER_STATE_KEY);
          this.freshDatabases.add(db);
          return;
        }
        await this.applyKey(db, state.key);
        await this.verifyKey(db);
        this.keyedDatabases.add(db);
        await migrateDatabase(db);
        await this.storeState({ ...state, status: 'ready' });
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
        state.version !== 1 ||
        !/^[0-9a-f]{64}$/i.test(state.key) ||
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

  async activateStoredKey(db: SQLiteDatabase): Promise<void> {
    const state = await this.getState();
    if (!state) throw new Error('Brak klucza do zaszyfrowanej bazy.');

    await this.applyKey(db, state.key);
    await this.verifyKey(db);
    this.keyedDatabases.add(db);
    await migrateDatabase(db);
    if (state.status !== 'ready') {
      await this.storeState({ ...state, status: 'ready' });
    }
  }

  async encryptNewDatabase(db: SQLiteDatabase, key: SecretKey, kdf: KdfMetadata): Promise<void> {
    this.assertSupportedPlatform();
    const nextState: DatabaseCipherState = {
      version: 1,
      status: 'pending',
      key: bytesToHex(key.bytes),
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
      await this.rekey(db, nextState.key);
    } else {
      await this.applyKey(db, nextState.key);
      this.freshDatabases.delete(db);
    }
    await this.verifyKey(db);
    this.keyedDatabases.add(db);
    await migrateDatabase(db);
  }

  async openWithKey(db: SQLiteDatabase, key: SecretKey): Promise<void> {
    this.assertSupportedPlatform();
    await this.applyKey(db, bytesToHex(key.bytes));
    await this.verifyKey(db);
    this.keyedDatabases.add(db);
  }

  async restoreDatabase(
    db: SQLiteDatabase,
    backup: SQLiteDatabase,
    key: SecretKey,
    kdf: KdfMetadata,
  ): Promise<void> {
    this.assertSupportedPlatform();
    const state: DatabaseCipherState = {
      version: 1,
      status: 'pending',
      key: bytesToHex(key.bytes),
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
      await this.rekey(db, state.key);
    } else {
      await this.applyKey(db, state.key);
      this.freshDatabases.delete(db);
    }
    await this.verifyKey(db);
    this.keyedDatabases.add(db);
    await db.execAsync('PRAGMA journal_mode = DELETE;');
    await SQLite.backupDatabaseAsync({ sourceDatabase: backup, destDatabase: db });
    await this.verifyKey(db);
    await migrateDatabase(db);
    await this.storeState({ ...state, status: 'ready' });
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
      version: 1,
      status: 'resetting',
      key: state.key,
      kdf: state.kdf,
      nextKey: bytesToHex(key.bytes),
      nextKdf: kdf,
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
    await this.storeState({
      version: 1,
      status: 'ready',
      key: state.nextKey,
      kdf: state.nextKdf,
    });
  }

  async markReady(key: SecretKey, kdf: KdfMetadata): Promise<void> {
    await this.storeState({
      version: 1,
      status: 'ready',
      key: bytesToHex(key.bytes),
      kdf,
    });
  }

  async getKeyHex(): Promise<string> {
    const state = await this.getState();
    if (!state || state.status !== 'ready') {
      throw new Error('Baza danych nie jest gotowa do eksportu.');
    }
    return state.key;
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
    const oldKeyWorks = nextKeyWorks ? false : await this.canOpenWithKey(state.key);
    if (!nextKeyWorks && !oldKeyWorks) {
      throw new Error('Nie można odzyskać bazy po przerwanym resecie. Klucze pozostawiono w SecureStore.');
    }

    const activeKey = nextKeyWorks ? state.nextKey : state.key;
    await this.applyKey(db, activeKey);
    await this.verifyKey(db);
    this.keyedDatabases.add(db);
    if (oldKeyWorks) {
      await this.rekey(db, state.nextKey);
      await this.verifyKey(db);
    }
    await this.storeState({
      version: 1,
      status: 'ready',
      key: state.nextKey,
      kdf: state.nextKdf,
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
