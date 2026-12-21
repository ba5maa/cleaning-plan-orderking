import NetInfo from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { api } from './api';
import { API_URL } from './config';
import { useAuth } from './auth';
import { File } from 'expo-file-system';
import { newQueueItem, retried, summarize, type QueueSummary } from './queue-model';
import { uploadScanPhoto } from './photo-upload';
import { deletePhoto, loadQueue, persistPhoto, photoExists, saveQueue } from './queue-store';
import { runSync, type ItemResult, type SyncOutcome } from './sync-engine';
import type { ChecklistEntry, QueueItem } from './types';

export interface SyncSummary {
  at: number;
  created: number;
  duplicates: number;
  rejected: number;
  photosUploaded: number;
  photosFailed: number;
  reason: string | null;
  stoppedBy: SyncOutcome['stoppedBy'];
  /** nothing to do */
  idle: boolean;
}

interface SyncState {
  items: QueueItem[];
  summary: QueueSummary;
  pendingCount: number; // items with something left to send
  failedCount: number; // items that need the user (refused scan / failed photo)
  online: boolean;
  syncing: boolean;
  lastSummary: SyncSummary | null;
  /** short success message right after a sync moved something */
  flash: string | null;
  enqueue: (input: { qr_token: string; room_id: string; room_name: string | null; floor: number | null; scanned_at: string; checklist: ChecklistEntry[]; photoSourceUri: string | null; scan_id?: string }) => Promise<QueueItem>;
  syncNow: () => Promise<SyncSummary>;
  discard: (scanId: string) => Promise<void>;
  /** drop only the photo of an item whose scan is already on the server */
  skipPhoto: (scanId: string) => Promise<void>;
  retry: (scanId: string) => Promise<void>;
}

const Ctx = createContext<SyncState | null>(null);

const IDLE: SyncSummary = { at: 0, created: 0, duplicates: 0, rejected: 0, photosUploaded: 0, photosFailed: 0, reason: null, stoppedBy: null, idle: true };

interface BatchResponse {
  results: ItemResult[];
}

// NetInfo's default "is the internet reachable?" probe hits a Google URL, which reads as OFFLINE on a LAN-only or
// filtered Wi-Fi even though our API is right there. Probe the API itself instead.
NetInfo.configure({ reachabilityUrl: `${API_URL}/health`, reachabilityTest: async (r) => r.status === 200, reachabilityMethod: 'GET', reachabilityLongTimeout: 30_000, reachabilityShortTimeout: 8_000, reachabilityRequestTimeout: 8_000 });

export function SyncProvider({ children }: { children: ReactNode }) {
  const { session, status } = useAuth();
  const userId = session?.user.id ?? null;
  const qc = useQueryClient();
  const [store, setStore] = useState<{ owner: string | null; items: QueueItem[] }>({ owner: null, items: [] });
  const [flash, setFlash] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSummary, setLastSummary] = useState<SyncSummary | null>(null);
  const itemsRef = useRef<QueueItem[]>([]);
  const running = useRef<Promise<SyncSummary> | null>(null);
  const userRef = useRef<string | null>(null);

  const items = useMemo(() => (store.owner === userId ? store.items : []), [store, userId]);

  const commit = useCallback(async (next: QueueItem[], forUser: string) => {
    itemsRef.current = next;
    setStore({ owner: forUser, items: next });
    await saveQueue(forUser, next);
  }, []);

  // load this user's queue on login (kept across logout so nothing is lost)
  useEffect(() => {
    userRef.current = userId;
    itemsRef.current = [];
    if (!userId) return;
    void loadQueue(userId).then((q) => {
      if (userRef.current === userId) {
        itemsRef.current = q;
        setStore({ owner: userId, items: q });
      }
    });
  }, [userId]);

  const syncNow = useCallback((): Promise<SyncSummary> => {
    // single-flight: a second trigger while syncing just joins the running one
    if (running.current) return running.current;
    const user = userRef.current;
    if (!user || summarize(itemsRef.current).waiting === 0) {
      return Promise.resolve(IDLE);
    }
    const job = (async (): Promise<SyncSummary> => {
      setSyncing(true);
      try {
        const outcome = await runSync(itemsRef.current, {
          syncBatch: async (batch) => (await api<BatchResponse>('/scans/sync', { method: 'POST', body: { scans: batch } })).results,
          // the part must be a Blob: expo-file-system's File (see photo-upload.ts for why)
          uploadPhoto: async (scanId, uri) => {
            await uploadScanPhoto(scanId, new File(uri) as unknown as Blob, (path, form) => api(path, { method: 'POST', form }));
          },
          photoExists,
          deleteFile: deletePhoto,
        }, (partial) => { if (userRef.current === user) void commit(partial, user); });
        if (userRef.current === user) await commit(outcome.items, user);
        const summary: SyncSummary = { at: Date.now(), created: outcome.created, duplicates: outcome.duplicates, rejected: outcome.rejected, photosUploaded: outcome.photosUploaded, photosFailed: outcome.photosFailed, reason: outcome.reason, stoppedBy: outcome.stoppedBy, idle: false };
        setLastSummary(summary);
        const moved = outcome.created + outcome.duplicates;
        if (moved > 0 && !outcome.stoppedBy) {
          setFlash(`${moved} cleaning${moved === 1 ? '' : 's'} synced${outcome.photosUploaded ? ` with ${outcome.photosUploaded} photo${outcome.photosUploaded === 1 ? '' : 's'}` : ''}.`);
          setTimeout(() => setFlash(null), 4500);
        }
        if (outcome.created + outcome.duplicates + outcome.photosUploaded > 0) {
          void qc.invalidateQueries({ queryKey: ['rooms'] });
          void qc.invalidateQueries({ queryKey: ['history'] });
        }
        return summary;
      } finally {
        setSyncing(false);
        running.current = null;
      }
    })();
    running.current = job;
    return job;
  }, [commit, qc]);

  const isOnline = (s: { isConnected: boolean | null; isInternetReachable: boolean | null }): boolean => s.isConnected !== false && s.isInternetReachable !== false;

  // auto-sync: reconnect, app foreground, and a gentle retry while something is pending
  useEffect(() => {
    if (status !== 'authed') return;
    const netSub = NetInfo.addEventListener((s) => {
      const nowOnline = isOnline(s);
      setOnline(nowOnline);
      if (nowOnline) void syncNow();
    });
    const appSub = AppState.addEventListener('change', (st) => { if (st === 'active') void syncNow(); });
    const timer = setInterval(() => {
      if (summarize(itemsRef.current).waiting > 0) void syncNow();
    }, 45_000);
    void NetInfo.fetch().then((s) => { setOnline(isOnline(s)); if (isOnline(s)) void syncNow(); });
    return () => { netSub(); appSub.remove(); clearInterval(timer); };
  }, [status, syncNow]);

  const enqueue = useCallback<SyncState['enqueue']>(async (input) => {
    const user = userRef.current;
    if (!user) throw new Error('Not signed in');
    const scan_id = input.scan_id ?? Crypto.randomUUID();
    const photo_uri = input.photoSourceUri ? await persistPhoto(input.photoSourceUri, scan_id) : null;
    const item: QueueItem = newQueueItem({ scan_id, qr_token: input.qr_token, room_id: input.room_id, room_name: input.room_name, floor: input.floor, scanned_at: input.scanned_at, checklist: input.checklist, photo_uri });
    await commit([...itemsRef.current.filter((i) => i.scan_id !== scan_id), item], user);
    return item;
  }, [commit]);

  const discard = useCallback(async (scanId: string) => {
    const user = userRef.current;
    if (!user) return;
    const target = itemsRef.current.find((i) => i.scan_id === scanId);
    if (target?.photo_uri) deletePhoto(target.photo_uri);
    await commit(itemsRef.current.filter((i) => i.scan_id !== scanId), user);
  }, [commit]);

  const skipPhoto = useCallback(async (scanId: string) => {
    const user = userRef.current;
    if (!user) return;
    const target = itemsRef.current.find((i) => i.scan_id === scanId);
    if (target?.photo_uri) deletePhoto(target.photo_uri);
    await commit(itemsRef.current
      .map((i) => (i.scan_id === scanId ? { ...i, photo_state: 'none' as const, photo_uri: null, photo_error: null } : i))
      .filter((i) => !(i.scan_state === 'synced' && (i.photo_state === 'none' || i.photo_state === 'uploaded'))), user);
  }, [commit]);

  const retry = useCallback(async (scanId: string) => {
    const user = userRef.current;
    if (!user) return;
    await commit(itemsRef.current.map((i) => (i.scan_id === scanId ? retried(i) : i)), user);
    void syncNow();
  }, [commit, syncNow]);

  const summary = useMemo(() => summarize(items), [items]);
  const pendingCount = summary.waiting;
  const failedCount = summary.attention;
  const value = useMemo<SyncState>(
    () => ({ items, summary, pendingCount, failedCount, online, syncing, lastSummary, flash, enqueue, syncNow, discard, skipPhoto, retry }),
    [items, summary, pendingCount, failedCount, online, syncing, lastSummary, flash, enqueue, syncNow, discard, skipPhoto, retry],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSync(): SyncState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useSync outside SyncProvider');
  return c;
}
