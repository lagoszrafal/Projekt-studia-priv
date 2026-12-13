import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import { useAuthStore } from '@/store/authStore';

export default function EntryLayout() {
  const params = useLocalSearchParams<{ autofillSaveId?: string | string[] }>();
  const status = useAuthStore((state) => state.status);
  const autofillSaveId = Array.isArray(params.autofillSaveId)
    ? params.autofillSaveId[0]
    : params.autofillSaveId;
  if (status !== 'UNLOCKED') {
    return <Redirect href={{ pathname: '/unlock', params: autofillSaveId ? { autofillSaveId } : undefined }} />;
  }
  return <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }} />;
}
