import type { SecureStorageService } from '../SecureStorageService';
import { PreAuthThemeService } from '../PreAuthThemeService';

function createStorage(initial: string | null = null) {
  let value = initial;
  const storage: SecureStorageService = {
    get: jest.fn(async () => value),
    set: jest.fn(async (_key, nextValue) => { value = nextValue; }),
    remove: jest.fn(async () => { value = null; }),
  };
  return { service: new PreAuthThemeService(storage), storage };
}

describe('PreAuthThemeService', () => {
  it('returns system theme when no preference was stored', async () => {
    const { service } = createStorage();
    await expect(service.get()).resolves.toBe('system');
  });

  it('returns and persists a supported pre-auth theme', async () => {
    const { service, storage } = createStorage();

    await service.set('dark');

    await expect(service.get()).resolves.toBe('dark');
    expect(storage.set).toHaveBeenCalledWith('vaultly.pre-auth-theme.v1', 'dark');
  });

  it('falls back to system for an invalid stored value', async () => {
    const { service } = createStorage('sepia');
    await expect(service.get()).resolves.toBe('system');
  });
});
