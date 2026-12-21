import Constants from 'expo-constants';

/**
 * API base URL. The phone must reach the backend over the LAN, so unless EXPO_PUBLIC_API_URL is
 * set we reuse the host the Expo dev server is served from (your PC's LAN IP) with port 3000.
 * The mobile app holds NO Supabase keys: it only talks to this API.
 */
function resolveApiUrl(): string {
  const explicit = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, '');
  const hostUri = Constants.expoConfig?.hostUri ?? '';
  const host = hostUri.split(':')[0];
  return `http://${host || 'localhost'}:3000`;
}

export const API_URL = resolveApiUrl();
export const TIMEZONE = 'Africa/Cairo';
export const DEFAULT_CHECKLIST = ['Floor cleaned', 'Trash emptied', 'Surfaces wiped', 'Supplies restocked'] as const;
