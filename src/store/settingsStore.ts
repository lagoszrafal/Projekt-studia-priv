import { create } from 'zustand';
import type { ThemePreference } from '@/theme/theme';
import type { AutoLockSeconds, ClipboardClearSeconds } from '@/types/Settings';

export type { AutoLockSeconds, ClipboardClearSeconds } from '@/types/Settings';
type SettingsStore = {
  theme: ThemePreference;
  autoLockSeconds: AutoLockSeconds;
  clipboardClearSeconds: ClipboardClearSeconds;
  setTheme: (theme: ThemePreference) => void;
  setAutoLockSeconds: (autoLockSeconds: AutoLockSeconds) => void;
  setClipboardClearSeconds: (clipboardClearSeconds: ClipboardClearSeconds) => void;
  resetToDefaults: () => void;
};
export const useSettingsStore = create<SettingsStore>((set) => ({
  theme: 'system',
  autoLockSeconds: 30,
  clipboardClearSeconds: 30,
  setTheme: (theme) => set({ theme }),
  setAutoLockSeconds: (autoLockSeconds) => set({ autoLockSeconds }),
  setClipboardClearSeconds: (clipboardClearSeconds) => set({ clipboardClearSeconds }),
  resetToDefaults: () => set({ theme: 'system', autoLockSeconds: 30, clipboardClearSeconds: 30 }),
}));
