import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { router } from 'expo-router';
import { shouldAutoLock } from '@/services/AutoLockService';
import { databaseCipherService, vaultSession } from '@/services/container';
import { useSQLiteContext } from 'expo-sqlite';
import { useAuthStore } from '@/store/authStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useVaultStore } from '@/store/vaultStore';

export function AutoLockController() {
  const db = useSQLiteContext();
  const status = useAuthStore((state) => state.status);
  const lock = useAuthStore((state) => state.lock);
  const clearSensitiveState = useVaultStore((state) => state.clearSensitiveState);
  const timeout = useSettingsStore((state) => state.autoLockSeconds);
  const backgroundedAt = useRef<number | null>(null);
  const currentState = useRef<AppStateStatus>(AppState.currentState);

  useEffect(() => {
    const lockNow = () => {
      vaultSession.lock();
      databaseCipherService.lockDatabase(db);
      clearSensitiveState();
      lock();
      router.replace('/unlock');
    };

    const subscription = AppState.addEventListener('change', (nextState) => {
      const wasActive = currentState.current === 'active';
      currentState.current = nextState;

      if (wasActive && nextState !== 'active') {
        backgroundedAt.current = Date.now();
        if (status === 'UNLOCKED' && timeout === 0) {
          lockNow();
        }
        return;
      }

      if (nextState === 'active' && backgroundedAt.current !== null) {
        const shouldLock =
          status === 'UNLOCKED' &&
          shouldAutoLock(backgroundedAt.current, Date.now(), timeout);
        backgroundedAt.current = null;

        if (shouldLock) {
          lockNow();
          return;
        }

        if (status === 'UNLOCKED' && vaultSession.isOpen() && databaseCipherService.isKeyed(db)) {
          void databaseCipherService.reapplyActiveKey(db).catch(() => undefined);
        }
      }
    });

    return () => subscription.remove();
  }, [clearSensitiveState, db, lock, status, timeout]);

  return null;
}