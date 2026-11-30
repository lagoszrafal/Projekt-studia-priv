import type { SecureStorageService } from './SecureStorageService';
import type { ThemePreference } from '@/theme/theme';

const PRE_AUTH_THEME_KEY = 'vaultly.pre-auth-theme.v1';
const THEME_VALUES: readonly ThemePreference[] = ['system', 'light', 'dark'];

export class PreAuthThemeService {
  constructor(private readonly storage: SecureStorageService) {}

  async get(): Promise<ThemePreference> {
    const value = await this.storage.get(PRE_AUTH_THEME_KEY);
    return value && THEME_VALUES.includes(value as ThemePreference)
      ? value as ThemePreference
      : 'system';
  }

  async set(theme: ThemePreference): Promise<void> {
    if (!THEME_VALUES.includes(theme)) throw new Error('Nieprawidłowy motyw.');
    await this.storage.set(PRE_AUTH_THEME_KEY, theme);
  }

  async clear(): Promise<void> {
    await this.storage.remove(PRE_AUTH_THEME_KEY);
  }
}
