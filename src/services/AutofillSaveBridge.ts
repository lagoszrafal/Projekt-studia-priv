import { Platform } from 'react-native';
import { requireNativeModule } from 'expo-modules-core';

export type PendingAutofillSave = {
  name: string;
  username: string;
  password: string;
  url: string | null;
  androidPackageName: string | null;
};

export type PendingAutofillGeneration = Omit<PendingAutofillSave, 'password'>;

type VaultlyCredentialProviderModule = {
  consumePendingAutofillSave: (requestId: string) => Promise<PendingAutofillSave | null>;
  completePendingAutofillSave: (requestId: string, saved: boolean) => Promise<void>;
  getPendingAutofillGeneration: (requestId: string) => Promise<PendingAutofillGeneration | null>;
  completePendingAutofillGeneration: (
    requestId: string,
    saved: boolean,
    username: string | null,
    password: string | null,
  ) => Promise<boolean>;
};

function nativeModule(): VaultlyCredentialProviderModule {
  if (Platform.OS !== 'android') {
    throw new Error('Przekazywanie haseł z Android Autofill jest dostępne tylko na Androidzie.');
  }
  return requireNativeModule<VaultlyCredentialProviderModule>('VaultlyCredentialProvider');
}

export function consumePendingAutofillSave(requestId: string) {
  return nativeModule().consumePendingAutofillSave(requestId);
}

export function completePendingAutofillSave(requestId: string, saved: boolean) {
  return nativeModule().completePendingAutofillSave(requestId, saved);
}

export function getPendingAutofillGeneration(requestId: string) {
  return nativeModule().getPendingAutofillGeneration(requestId);
}

export function completePendingAutofillGeneration(
  requestId: string,
  saved: boolean,
  username: string | null,
  password: string | null,
) {
  return nativeModule().completePendingAutofillGeneration(requestId, saved, username, password);
}
