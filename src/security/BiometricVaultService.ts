import type { VaultSession } from './VaultSession';
import type { BiometricsService } from './BiometricsService';
import type { SecureStorageService } from './SecureStorageService';
import { bytesToHex, hexToBytes } from '@/utils/hex';
import { BiometricUnavailableError, VaultCorruptedError } from '@/utils/errors';
import type { CryptoProvider } from '@/crypto/CryptoProvider';
import type { DatabaseCipherService } from '@/database/DatabaseCipherService';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { EncryptedPayload } from '@/crypto/types';

const BIOMETRIC_ENABLED_KEY = 'vaultly.biometric.enabled.v1';
const BIOMETRIC_VAULT_KEY = 'vaultly.biometric.vault-key.v1';
const BIOMETRIC_WRAPPER_KEY = 'vaultly.biometric.wrapper-key.v1';
const BIOMETRIC_PAYLOAD = 'vaultly.biometric.payload.v1';
const BIOMETRIC_PAYLOAD_AAD = new TextEncoder().encode('vaultly:biometric-payload:v1');
const VAULT_KEY_BYTES = 32;

export class BiometricVaultService {
  constructor(
    private readonly biometrics: BiometricsService,
    private readonly storage: SecureStorageService,
    private readonly session: VaultSession,
    private readonly crypto?: CryptoProvider,
    private readonly databaseCipher?: DatabaseCipherService,
  ) {}

  async isEnabled(): Promise<boolean> {
    return (await this.storage.get(BIOMETRIC_ENABLED_KEY)) === 'true';
  }

  async isAvailable(): Promise<boolean> {
    return this.biometrics.isAvailable();
  }

  async enable(db?: SQLiteDatabase): Promise<void> {
    if (!(await this.biometrics.isAvailable())) throw new BiometricUnavailableError();
    if (!this.crypto || !this.databaseCipher) throw new VaultCorruptedError();

    const sqlKeyHex = db ? await this.databaseCipher.getKeyHex(db) : null;
    if (!sqlKeyHex) throw new VaultCorruptedError();
    const payload = new TextEncoder().encode(JSON.stringify({
      vaultKey: bytesToHex(this.session.requireKey().bytes),
      sqlKey: sqlKeyHex,
    }));
    const wrapper = await this.crypto.generateVaultKey();
    try {
      const sealed = await this.crypto.encrypt(payload, wrapper, BIOMETRIC_PAYLOAD_AAD);
      await this.storage.set(
        BIOMETRIC_PAYLOAD,
        JSON.stringify({
          wrapper: bytesToHex(wrapper.bytes),
          sealed,
        }),
        true,
      );
      await this.storage.remove(BIOMETRIC_WRAPPER_KEY);
      await this.storage.remove(BIOMETRIC_VAULT_KEY);
      await this.storage.set(BIOMETRIC_ENABLED_KEY, 'true');
    } catch (error) {
      await this.disable();
      throw error;
    } finally {
      payload.fill(0);
      this.crypto.destroyKey(wrapper);
    }
  }

  async unlock(db?: SQLiteDatabase): Promise<boolean> {
    this.session.lock();
    if (!(await this.isEnabled())) return false;
    if (!this.crypto || !this.databaseCipher) throw new VaultCorruptedError();

    try {
      const storedJson = await this.storage.get(BIOMETRIC_PAYLOAD, true);
      if (!storedJson || !db) {
        await this.disable();
        return false;
      }

      let wrapperHex: string;
      let sealed: EncryptedPayload;
      let legacyPayload = false;
      try {
        const stored = JSON.parse(storedJson) as {
          wrapper?: unknown;
          sealed?: unknown;
        };
        if (typeof stored.wrapper === 'string' && stored.sealed) {
          wrapperHex = stored.wrapper;
          sealed = stored.sealed as EncryptedPayload;
        } else {
          legacyPayload = true;
          const legacyWrapperHex = await this.storage.get(BIOMETRIC_WRAPPER_KEY, true);
          if (!legacyWrapperHex) throw new VaultCorruptedError();
          wrapperHex = legacyWrapperHex;
          sealed = stored as unknown as EncryptedPayload;
        }
      } catch {
        await this.disable();
        throw new VaultCorruptedError();
      }

      let wrapper: { bytes: Uint8Array };
      try {
        wrapper = { bytes: hexToBytes(wrapperHex) };
        if (wrapper.bytes.length !== 32) throw new VaultCorruptedError();
      } catch {
        await this.disable();
        throw new VaultCorruptedError();
      }

      let payloadBytes: Uint8Array;
      try {
        payloadBytes = await this.crypto.decrypt(sealed, wrapper, BIOMETRIC_PAYLOAD_AAD);
      } catch {
        await this.disable();
        throw new VaultCorruptedError();
      }

      try {
        const payload = JSON.parse(new TextDecoder().decode(payloadBytes)) as {
          vaultKey?: unknown;
          sqlKey?: unknown;
        };
        if (typeof payload.vaultKey !== 'string' || typeof payload.sqlKey !== 'string') {
          throw new VaultCorruptedError();
        }
        const vaultKeyBytes = hexToBytes(payload.vaultKey);
        if (vaultKeyBytes.length !== VAULT_KEY_BYTES) {
          vaultKeyBytes.fill(0);
          throw new VaultCorruptedError();
        }
        if (!/^[0-9a-f]{64}$/i.test(payload.sqlKey)) {
          vaultKeyBytes.fill(0);
          throw new VaultCorruptedError();
        }
        if (legacyPayload) {
          await this.storage.set(
            BIOMETRIC_PAYLOAD,
            JSON.stringify({ wrapper: wrapperHex, sealed }),
            false,
          );
          await this.storage.remove(BIOMETRIC_WRAPPER_KEY);
        }
        await this.databaseCipher.openWithKeyHex(db, payload.sqlKey);
        this.session.open({ bytes: vaultKeyBytes });
        return true;
      } finally {
        payloadBytes.fill(0);
        this.crypto.destroyKey(wrapper);
      }
    } catch (error) {
      this.session.lock();
      throw error;
    }
  }

  async disable(): Promise<void> {
    await Promise.all([
      this.storage.remove(BIOMETRIC_VAULT_KEY),
      this.storage.remove(BIOMETRIC_WRAPPER_KEY),
      this.storage.remove(BIOMETRIC_PAYLOAD),
      this.storage.remove(BIOMETRIC_ENABLED_KEY),
    ]);
  }
}
