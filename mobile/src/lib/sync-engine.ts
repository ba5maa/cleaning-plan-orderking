import { isComplete } from './queue-model';
import { ApiError } from './errors';
import type { ApiErrorBody, ChecklistEntry, QueueItem } from './types';

/**
 * Pure offline-sync algorithm (no React, no storage) so it can be unit tested.
 *
 * Two idempotent steps with SEPARATE state per queue item:
 *   1. scan  : POST /scans/sync. The server's primary key is the client `scan_id`, so a replay returns
 *              "duplicate" and never creates a second cleaning. Once the server has it -> scan_state = synced.
 *   2. photo : POST /scans/:id/photo, only after step 1, retried independently until attached. A second
 *              upload is a no-op on the server ("already_attached").
 * An item leaves the queue only when both are done. A failed photo never re-sends the scan, a
 * failed scan never blocks other items' photos, and every error is stored on the item.
 */

export interface SyncPayload {
  scan_id: string;
  qr_token: string;
  scanned_at: string;
  checklist: ChecklistEntry[];
}

export interface OkResult {
  scan_id: string | null;
  status: 'created' | 'duplicate';
  retryable: false;
}
export interface BadResult {
  scan_id: string | null;
  status: 'rejected' | 'failed';
  retryable: boolean;
  error: ApiErrorBody;
}
export type ItemResult = OkResult | BadResult;
const isOk = (r: ItemResult): r is OkResult => r.status === 'created' || r.status === 'duplicate';

export interface SyncDeps {
  syncBatch: (items: SyncPayload[]) => Promise<ItemResult[]>;
  uploadPhoto: (scanId: string, uri: string) => Promise<void>;
  photoExists: (uri: string) => boolean;
  deleteFile: (uri: string) => void;
  now?: () => Date;
}

export interface SyncOutcome {
  items: QueueItem[]; // what is left on the device
  created: number;
  duplicates: number;
  rejected: number;
  photosUploaded: number;
  photosFailed: number;
  stoppedBy: 'network' | 'server' | 'unauthorized' | null;
  /** short human reason when something is still waiting because of an error */
  reason: string | null;
}

const BATCH = 50;

const toPayload = (i: QueueItem): SyncPayload => ({ scan_id: i.scan_id, qr_token: i.qr_token, scanned_at: i.scanned_at, checklist: i.checklist });

/** A photo the server refuses for good (retrying the same bytes can never work). */
const isPermanentPhotoError = (e: ApiError): boolean => e.kind === 'client' || (e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status));

export async function runSync(initial: QueueItem[], deps: SyncDeps, onProgress?: (items: QueueItem[]) => void): Promise<SyncOutcome> {
  let items = initial.map((i) => ({ ...i }));
  const out: SyncOutcome = { items, created: 0, duplicates: 0, rejected: 0, photosUploaded: 0, photosFailed: 0, stoppedBy: null, reason: null };
  const stamp = (): string => (deps.now ?? (() => new Date()))().toISOString();
  const update = (id: string, patch: Partial<QueueItem>): void => {
    items = items.map((i) => (i.scan_id === id ? { ...i, ...patch, last_attempt_at: stamp() } : i));
  };
  const stopFor = (e: unknown): NonNullable<SyncOutcome['stoppedBy']> => {
    if (e instanceof ApiError) return e.isNetwork ? 'network' : e.status === 401 ? 'unauthorized' : 'server';
    return 'server';
  };
  const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

  // ---- 1. scans -------------------------------------------------------------
  const toSend = items.filter((i) => i.scan_state === 'pending');
  for (let n = 0; n < toSend.length && !out.stoppedBy; n += BATCH) {
    const chunk = toSend.slice(n, n + BATCH);
    try {
      const results = await deps.syncBatch(chunk.map(toPayload));
      const byId = new Map(results.filter((r) => r.scan_id).map((r): [string, ItemResult] => [r.scan_id as string, r]));
      for (const item of chunk) {
        const r = byId.get(item.scan_id);
        if (!r) { update(item.scan_id, { scan_attempts: item.scan_attempts + 1, scan_error: 'The server did not answer for this scan - will retry.' }); continue; }
        if (isOk(r)) {
          if (r.status === 'created') out.created++; else out.duplicates++;
          update(item.scan_id, { scan_state: 'synced', scan_error: null, scan_attempts: item.scan_attempts + 1 });
        } else if (r.status === 'rejected' || !r.retryable) {
          out.rejected++;
          update(item.scan_id, { scan_state: 'rejected', scan_error: r.error.message, scan_attempts: item.scan_attempts + 1 });
        } else {
          update(item.scan_id, { scan_error: r.error.message, scan_attempts: item.scan_attempts + 1 });
        }
      }
    } catch (e) {
      out.stoppedBy = stopFor(e);
      out.reason = messageOf(e);
      for (const item of chunk) update(item.scan_id, { scan_attempts: item.scan_attempts + 1, scan_error: messageOf(e) });
    }
    onProgress?.(items);
  }

  // ---- 2. photos: independent of step 1's outcome for OTHER items -------------
  // (skipped only when the network/session itself is gone)
  const canUpload = out.stoppedBy !== 'network' && out.stoppedBy !== 'unauthorized';
  for (const item of canUpload ? items.filter((i) => i.scan_state === 'synced' && i.photo_state === 'pending') : []) {
    const uri = item.photo_uri;
    if (!uri || !deps.photoExists(uri)) {
      out.photosFailed++;
      update(item.scan_id, { photo_state: 'failed', photo_error: 'The photo file is no longer on this phone.', photo_uri: null });
      continue;
    }
    try {
      await deps.uploadPhoto(item.scan_id, uri);
      out.photosUploaded++;
      deps.deleteFile(uri);
      update(item.scan_id, { photo_state: 'uploaded', photo_error: null, photo_uri: null, photo_attempts: item.photo_attempts + 1 });
    } catch (e) {
      const attempts = item.photo_attempts + 1;
      if (e instanceof ApiError && isPermanentPhotoError(e)) {
        // the cleaning itself is safely recorded; keep the file so the user can retry or skip it
        out.photosFailed++;
        update(item.scan_id, { photo_state: 'failed', photo_error: e.message, photo_attempts: attempts });
      } else {
        update(item.scan_id, { photo_error: messageOf(e), photo_attempts: attempts });
        out.stoppedBy = stopFor(e);
        out.reason = messageOf(e);
        if (out.stoppedBy !== 'server') break; // network / session: no point trying the next one
      }
    }
    onProgress?.(items);
  }

  // ---- 3. drop finished items -----------------------------------------------
  items = items.filter((i) => !isComplete(i));
  out.items = items;
  onProgress?.(items);
  return out;
}
