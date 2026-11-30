import type { CryptoProvider } from '@/crypto/CryptoProvider';
import type { SecretKey } from '@/crypto/types';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { DatabaseCipherService } from '@/database/DatabaseCipherService';
import type { BiometricsService } from '../BiometricsService';
import { BiometricVaultService } from '../BiometricVaultService';
import type { SecureStorageService } from '../SecureStorageService';
import { VaultSession } from '../VaultSession';

class MemoryStorage implements SecureStorageService {
  readonly values = new Map<string, string>();
  authenticatedReads = 0;
  authenticatedWrites = 0;

  async get(key: string, requireAuthentication = false): Promise<string | null> {
    if (requireAuthentication) this.authenticatedReads += 1;
    return this.values.get(key) ?? null;
  }

  async set(key: string, value: string, requireAuthentication = false): Promise<void> {
    if (requireAuthentication) this.authenticatedWrites += 1;
    this.values.set(key, value);
  }

  async remove(key: string): Promise<void> {
    this.values.delete(key);
  }
}

const biometrics = (available: boolean): BiometricsService => ({
  isAvailable: async () => available,
  authenticate: async () => available,
});

const crypto = {
  destroyKey: (key: SecretKey) => key.bytes.fill(0),
  generateVaultKey: async () => ({ bytes: new Uint8Array(32).fill(4) }),
  encrypt: async (plaintext: Uint8Array) => ({
    ciphertext: Array.from(plaintext, (byte) => byte.toString(16).padStart(2, '0')).join(''),
    nonce: 'test-nonce',
    authenticationTag: 'test-tag',
    cryptoVersion: 1,
  }),
  decrypt: async (payload: { ciphertext: string }) =>
    new Uint8Array(payload.ciphertext.match(/.{2}/g)?.map((byte) => parseInt(byte, 16)) ?? []),
} as unknown as CryptoProvider;

const databaseCipher = {
  getKeyHex: async () => 'ab'.repeat(32),
  openWithKeyHex: async () => undefined,
} as unknown as DatabaseCipherService;

const db = {} as SQLiteDatabase;

describe('BiometricVaultService', () => {
  it('zapisuje klucz z wymaganiem uwierzytelnienia i odtwarza sesję', async () => {
    const storage = new MemoryStorage();
    const originalSession = new VaultSession(crypto);
    originalSession.open({ bytes: new Uint8Array(32).fill(7) });
    const enrollment = new BiometricVaultService(biometrics(true), storage, originalSession, crypto, databaseCipher);

    await enrollment.enable(db);
    expect(storage.authenticatedWrites).toBe(1);

    originalSession.lock();
    await expect(enrollment.unlock(db)).resolves.toBe(true);
    expect(storage.authenticatedReads).toBe(1);
    expect(originalSession.requireKey().bytes).toEqual(new Uint8Array(32).fill(7));
  });

  it('nie włącza funkcji bez silnej biometrii', async () => {
    const session = new VaultSession(crypto);
    session.open({ bytes: new Uint8Array(32).fill(3) });
    const service = new BiometricVaultService(biometrics(false), new MemoryStorage(), session, crypto, databaseCipher);

    await expect(service.enable()).rejects.toThrow('Uwierzytelnianie biometryczne jest niedostępne.');
  });

  it('wyłącza biometrię i usuwa zapisany klucz sejfu', async () => {
    const storage = new MemoryStorage();
    const session = new VaultSession(crypto);
    session.open({ bytes: new Uint8Array(32).fill(5) });
    const service = new BiometricVaultService(biometrics(true), storage, session, crypto, databaseCipher);

    await service.enable(db);
    await service.disable();

    await expect(service.isEnabled()).resolves.toBe(false);
    expect(storage.values.has('vaultly.biometric.vault-key.v1')).toBe(false);
  });

  it('wyłącza biometrię, gdy chroniony klucz został unieważniony', async () => {
    const storage = new MemoryStorage();
    storage.values.set('vaultly.biometric.enabled.v1', 'true');
    const session = new VaultSession(crypto);
    const service = new BiometricVaultService(biometrics(true), storage, session, crypto, databaseCipher);

    await expect(service.unlock()).resolves.toBe(false);
    await expect(service.isEnabled()).resolves.toBe(false);
    expect(session.isOpen()).toBe(false);
  });
});
