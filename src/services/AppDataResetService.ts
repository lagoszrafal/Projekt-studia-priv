import { Directory, File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { BiometricVaultService } from '@/security/BiometricVaultService';
import type { VaultSession } from '@/security/VaultSession';
import type { SecureRandom } from '@/crypto/Random';
import { DEFAULT_KDF_PARAMETERS, type KdfMetadata, type SecretKey } from '@/crypto/types';
import type { DatabaseCipherService } from '@/database/DatabaseCipherService';
import { bytesToHex } from '@/utils/hex';
import type { ClipboardService } from './ClipboardService';

export class AppDataResetService {
  constructor(
    private readonly db: SQLiteDatabase,
    private readonly biometricVault: Pick<BiometricVaultService, 'disable'>,
    private readonly session: Pick<VaultSession, 'lock'>,
    private readonly clipboard: Pick<ClipboardService, 'clear'>,
    private readonly random: SecureRandom,
    private readonly databaseCipher: Pick<DatabaseCipherService, 'beginResetKeyRotation' | 'completeResetKeyRotation'>,
  ) {}

  async reset(): Promise<void> {
    this.session.lock();
    await this.biometricVault.disable();
    await this.clipboard.clear();
    clearCachedVaultArtifacts();

    const keyBytes = this.random.bytes(32);
    let saltBytes: Uint8Array | null = null;
    try {
      saltBytes = this.random.bytes(16);
      const key: SecretKey = { bytes: keyBytes };
      const kdf: KdfMetadata = { ...DEFAULT_KDF_PARAMETERS, salt: bytesToHex(saltBytes) };
      await this.databaseCipher.beginResetKeyRotation(this.db, key, kdf);
      await this.db.execAsync('PRAGMA secure_delete = ON;');
      await this.db.withExclusiveTransactionAsync(async (transaction) => {
        await transaction.execAsync(`
          DELETE FROM vault_entries;
          DELETE FROM categories;
          DELETE FROM settings;
          DELETE FROM vault_metadata;
        `);
      });

      const checkpoint = await this.db.getFirstAsync<{ busy: number }>('PRAGMA wal_checkpoint(TRUNCATE)');
      if (!checkpoint || checkpoint.busy !== 0) {
        throw new Error('Nie można bezpiecznie zakończyć resetu: checkpoint WAL jest zajęty.');
      }
      await this.db.execAsync('VACUUM;');
      await this.databaseCipher.completeResetKeyRotation(this.db);
    } finally {
      keyBytes.fill(0);
      if (saltBytes) saltBytes.fill(0);
    }
  }
}

function clearCachedVaultArtifacts(): void {
  const cacheDirectory = new Directory(Paths.cache);
  for (const entry of cacheDirectory.list()) {
    if (
      entry instanceof File &&
      /^vaultly-(?:staging-[^/]+\.db|restore-\d+\.db|backup-[^/]+\.vaultly)(?:-(?:wal|shm))?$/.test(entry.name)
    ) {
      entry.delete();
    }
  }
}
