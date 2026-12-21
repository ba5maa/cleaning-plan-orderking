import * as SecureStore from 'expo-secure-store';
import type { Session } from './types';

const KEY = 'orderking.session.v1';

/** The JWT lives in the OS keystore (Keychain / Android Keystore) via SecureStore. */
export async function loadSession(): Promise<Session | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    if (!s.token || !s.user?.id || typeof s.expiresAt !== 'number') return null;
    return s;
  } catch {
    return null;
  }
}

export async function saveSession(s: Session): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(s));
}

export async function clearSession(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
}
