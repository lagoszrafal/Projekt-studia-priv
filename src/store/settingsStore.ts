import { create } from 'zustand';
import type { ThemePreference } from '@/theme/theme';
import { DEFAULT_SWIPE_ACTIONS, type AutoLockSeconds, type ClipboardClearSeconds, type SwipeAction, type SwipeActions, type SwipeDirection } from '@/types/Settings';

export type { AutoLockSeconds, ClipboardClearSeconds, SwipeAction, SwipeActions, SwipeDirection } from '@/types/Settings';
type SettingsStore = {
  theme: ThemePreference;
  autoLockSeconds: AutoLockSeconds;
  clipboardClearSeconds: ClipboardClearSeconds;
  swipeActions: SwipeActions;
  setTheme: (theme: ThemePreference) => void;
  setAutoLockSeconds: (autoLockSeconds: AutoLockSeconds) => void;
  setClipboardClearSeconds: (clipboardClearSeconds: ClipboardClearSeconds) => void;
  setSwipeActions: (swipeActions: SwipeActions) => void;
  setSwipeAction: (direction: SwipeDirection, action: SwipeAction) => void;
  resetToDefaults: () => void;
};
export const useSettingsStore = create<SettingsStore>((set) => ({
  theme: 'system',
  autoLockSeconds: 30,
  clipboardClearSeconds: 30,
  swipeActions: DEFAULT_SWIPE_ACTIONS,
  setTheme: (theme) => set({ theme }),
  setAutoLockSeconds: (autoLockSeconds) => set({ autoLockSeconds }),
  setClipboardClearSeconds: (clipboardClearSeconds) => set({ clipboardClearSeconds }),
  setSwipeActions: (swipeActions) => set({ swipeActions }),
  setSwipeAction: (direction, action) => set((state) => ({
    swipeActions: { ...state.swipeActions, [direction]: action },
  })),
  resetToDefaults: () => set({
    theme: 'system',
    autoLockSeconds: 30,
    clipboardClearSeconds: 30,
    swipeActions: DEFAULT_SWIPE_ACTIONS,
  }),
}));
