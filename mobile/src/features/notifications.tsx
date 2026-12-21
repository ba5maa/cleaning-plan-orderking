import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { errorText } from '../lib/format';
import { useMyRooms, useRoomViews } from './rooms';
import { planLocalReminders, REMINDER_PREFIX } from './reminders';

/**
 * Overdue alerts, two layers:
 *  1. REMOTE push (Expo push service): the backend job sends one push per newly overdue occurrence. Needs an EAS
 *     project id for the Expo push token; works in Expo Go on iOS, NOT in Expo Go on Android (SDK 53+).
 *  2. LOCAL fallback (works everywhere, also offline): a notification scheduled for each pending window end,
 *     cancelled the moment the room is scanned. Only used while remote push is not active, so nobody is alerted twice.
 */

export type PermissionState = 'undetermined' | 'denied' | 'granted';
export type RemoteState = 'off' | 'registered' | 'unavailable';

interface NotifState {
  permission: PermissionState;
  remote: RemoteState;
  remoteReason: string | null;
  localCount: number;
  busy: boolean;
  error: string | null;
  promptDismissed: boolean;
}

let state: NotifState = { permission: 'undetermined', remote: 'off', remoteReason: null, localCount: 0, busy: false, error: null, promptDismissed: true };
const listeners = new Set<() => void>();
const set = (patch: Partial<NotifState>): void => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void): (() => void) => { listeners.add(l); return () => listeners.delete(l); };
const PROMPT_KEY = 'orderking.notif.prompt-dismissed.v1';

// eslint-disable-next-line import/namespace -- enum is re-exported via `export *`, which the lint rule cannot follow
const toPermission = (s: Notifications.NotificationPermissionsStatus): PermissionState => (s.granted || s.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL ? 'granted' : s.canAskAgain ? 'undetermined' : 'denied');

export async function refreshPermission(): Promise<PermissionState> {
  const p = toPermission(await Notifications.getPermissionsAsync());
  set({ permission: p });
  return p;
}

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim() ?? undefined;
}

let currentToken: string | null = null;

async function registerRemote(): Promise<void> {
  if (Platform.OS === 'android') {
    // eslint-disable-next-line import/namespace -- same as above
    await Notifications.setNotificationChannelAsync('overdue', { name: 'Overdue rooms', importance: Notifications.AndroidImportance.HIGH });
  }
  if (!Device.isDevice) return set({ remote: 'unavailable', remoteReason: 'Push tokens need a real phone, not a simulator.' });
  const id = projectId();
  if (!id) return set({ remote: 'unavailable', remoteReason: 'No Expo project id configured (see README, "Push notifications"). Using on-device reminders instead.' });
  try {
    const t = await Notifications.getExpoPushTokenAsync({ projectId: id });
    await api('/push/register', { method: 'POST', body: { token: t.data, platform: Platform.OS } });
    currentToken = t.data;
    set({ remote: 'registered', remoteReason: null });
  } catch (e) {
    // e.g. Expo Go on Android: remote push was removed in SDK 53
    set({ remote: 'unavailable', remoteReason: `Remote push is not available here (${errorText(e, 'unknown error')}). Using on-device reminders instead.` });
  }
}

/** Ask the OS (only when the user taps "Turn on"), then register for remote push. */
export async function enableNotifications(): Promise<void> {
  set({ busy: true, error: null });
  try {
    let p = await refreshPermission();
    if (p === 'undetermined') {
      await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: true } });
      p = await refreshPermission();
    }
    if (p === 'granted') await registerRemote();
  } catch (e) {
    set({ error: errorText(e) });
  } finally {
    set({ busy: false });
  }
}

export async function disableNotifications(): Promise<void> {
  set({ busy: true, error: null });
  try {
    if (currentToken) await api('/push/register', { method: 'DELETE', body: { token: currentToken } }).catch(() => undefined);
    currentToken = null;
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(scheduled.filter((n) => n.identifier.startsWith(REMINDER_PREFIX)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
    set({ remote: 'off', remoteReason: null, localCount: 0 });
  } finally {
    set({ busy: false });
  }
}

/** Call before logging out so this phone stops receiving the signed-out user's alerts. */
export async function unregisterPush(): Promise<void> {
  if (currentToken) await api('/push/register', { method: 'DELETE', body: { token: currentToken } }).catch(() => undefined);
  currentToken = null;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.filter((n) => n.identifier.startsWith(REMINDER_PREFIX)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
  set({ remote: 'off', localCount: 0 });
}

export function dismissPrompt(): void {
  set({ promptDismissed: true });
  void AsyncStorage.setItem(PROMPT_KEY, '1');
}

function summaryOf(s: NotifState): string {
  if (s.permission === 'denied') return 'Off in system settings';
  if (s.permission !== 'granted') return 'Off';
  return s.remote === 'registered' ? 'On · push' : `On · reminders${s.localCount ? ` (${s.localCount})` : ''}`;
}

export function useNotifications() {
  const s = useSyncExternalStore(subscribe, () => state);
  return { ...s, summary: summaryOf(s), enable: enableNotifications, disable: disableNotifications, dismissPrompt };
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

function openTarget(data: unknown): void {
  const roomId = (data as { roomId?: unknown } | null)?.roomId;
  if (typeof roomId === 'string') router.push({ pathname: '/room/[roomId]', params: { roomId } });
}

/** Mounted once under the providers: permission bootstrap, token registration, local reminders, tap handling. */
export function NotificationsBridge() {
  const { status } = useAuth();
  const authed = status === 'authed';
  const rooms = useMyRooms();
  const views = useRoomViews(rooms.data);
  const pendingTarget = useRef<unknown>(null);

  // permission + (if already granted) silent registration; remember whether the soft prompt was dismissed
  useEffect(() => {
    if (!authed) return;
    void AsyncStorage.getItem(PROMPT_KEY).then((v) => set({ promptDismissed: v === '1' }));
    void refreshPermission().then((p) => { if (p === 'granted') void registerRemote(); });
  }, [authed]);

  // tapping a notification opens that room (also from a cold start, once signed in)
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      if (authed) openTarget(r.notification.request.content.data);
      else pendingTarget.current = r.notification.request.content.data;
    });
    void Notifications.getLastNotificationResponseAsync().then((r) => { if (r) pendingTarget.current = r.notification.request.content.data; });
    return () => sub.remove();
  }, [authed]);
  useEffect(() => {
    if (authed && pendingTarget.current) {
      const t = pendingTarget.current;
      pendingTarget.current = null;
      setTimeout(() => openTarget(t), 400); // let the tabs mount first
    }
  }, [authed]);

  // local fallback: keep "room not scanned by window end" reminders in sync with what is still due
  useEffect(() => {
    if (!authed || state.permission !== 'granted') return;
    let cancelled = false;
    void (async () => {
      const scheduled = (await Notifications.getAllScheduledNotificationsAsync()).filter((n) => n.identifier.startsWith(REMINDER_PREFIX));
      const plan = planLocalReminders(state.remote === 'registered' ? [] : views, scheduled.map((n) => n.identifier), Date.now());
      if (cancelled) return;
      for (const id of plan.cancel) await Notifications.cancelScheduledNotificationAsync(id);
      for (const r of plan.schedule) {
        await Notifications.scheduleNotificationAsync({
          identifier: r.id,
          content: { title: `${r.roomName} is overdue`, body: r.body, data: { roomId: r.roomId, scheduleId: r.scheduleId }, ...(Platform.OS === 'android' ? { channelId: 'overdue' } : {}) },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at },
        });
      }
      set({ localCount: plan.keep.length + plan.schedule.length });
    })();
    return () => { cancelled = true; };
  }, [authed, views]);

  return null;
}
