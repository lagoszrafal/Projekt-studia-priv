import type { ThemePreference } from '@/theme/theme';

export type AutoLockSeconds = 0 | 30 | 60 | 300 | 900;
export type ClipboardClearSeconds = 30 | 60 | 90 | null;
export type SwipeAction = 'delete' | 'edit' | 'copy' | 'favorite';
export type SwipeDirection = 'left' | 'right';
export type SwipeActions = Record<SwipeDirection, SwipeAction>;

export const DEFAULT_SWIPE_ACTIONS: SwipeActions = {
  left: 'copy',
  right: 'delete',
};

export interface Settings {
  theme: ThemePreference;
  autoLockSeconds: AutoLockSeconds;
  clipboardClearSeconds: ClipboardClearSeconds;
  biometricsEnabled: boolean;
  swipeActions: SwipeActions;
}
