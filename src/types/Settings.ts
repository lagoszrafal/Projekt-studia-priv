import type { ThemePreference } from '@/theme/theme';

export type AutoLockSeconds = 0 | 30 | 60 | 300 | 900;
export type ClipboardClearSeconds = 30 | 60 | 90 | null;

export interface Settings {
  theme: ThemePreference;
  autoLockSeconds: AutoLockSeconds;
  clipboardClearSeconds: ClipboardClearSeconds;
  biometricsEnabled: boolean;
}
