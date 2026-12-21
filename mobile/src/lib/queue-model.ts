import type { ChecklistEntry, QueueItem } from './types';

/**
 * Pure queue state machine (no React, no storage). All the rules about when an item is waiting,
 * needs attention or is finished live here so they can be unit tested.
 *
 *   scan_state : pending -> synced            (server has the scan: created OR duplicate)
 *                pending -> rejected          (server refused it for good: unknown QR, inactive room)
 *   photo_state: none | pending -> uploaded   (server attached it, or already had one)
 *                pending -> failed            (server refuses this file for good, or the file is gone)
 *   retry      : rejected/failed -> pending   (user pressed Retry)
 *   complete   : scan synced AND photo in {none, uploaded}  -> removed from the queue
 */

export function newQueueItem(input: {
  scan_id: string;
  qr_token: string;
  room_id: string;
  room_name: string | null;
  floor: number | null;
  scanned_at: string;
  checklist: ChecklistEntry[];
  photo_uri: string | null;
  now?: Date;
}): QueueItem {
  return {
    scan_id: input.scan_id,
    qr_token: input.qr_token,
    room_id: input.room_id,
    room_name: input.room_name,
    floor: input.floor,
    scanned_at: input.scanned_at,
    checklist: input.checklist,
    photo_uri: input.photo_uri,
    scan_state: 'pending',
    scan_error: null,
    scan_attempts: 0,
    photo_state: input.photo_uri ? 'pending' : 'none',
    photo_error: null,
    photo_attempts: 0,
    last_attempt_at: null,
    created_at: (input.now ?? new Date()).toISOString(),
  };
}

export const isComplete = (i: QueueItem): boolean => i.scan_state === 'synced' && (i.photo_state === 'none' || i.photo_state === 'uploaded');

/** Needs the user: a refused scan, or a photo the server will never accept. */
export const needsAttention = (i: QueueItem): boolean => i.scan_state === 'rejected' || i.photo_state === 'failed';

/** Something still has to be sent and nothing is blocking it. */
export const isWaiting = (i: QueueItem): boolean => i.scan_state === 'pending' || (i.scan_state === 'synced' && i.photo_state === 'pending');

export type ItemPhase = 'waiting-scan' | 'waiting-photo' | 'rejected' | 'photo-failed' | 'complete';
export function phaseOf(i: QueueItem): ItemPhase {
  if (i.scan_state === 'rejected') return 'rejected';
  if (i.scan_state === 'pending') return 'waiting-scan';
  if (i.photo_state === 'failed') return 'photo-failed';
  if (i.photo_state === 'pending') return 'waiting-photo';
  return 'complete';
}

export const phaseLabel: Record<ItemPhase, string> = {
  'waiting-scan': 'Waiting to sync',
  'waiting-photo': 'Cleaning saved - photo waiting',
  rejected: 'Rejected by the server',
  'photo-failed': 'Cleaning saved - photo failed',
  complete: 'Synced',
};

export interface QueueSummary {
  waiting: number; // items with something left to send
  scansWaiting: number;
  photosWaiting: number;
  attention: number;
  lastError: string | null; // most recent error of a waiting item (why it is still waiting)
}

export function summarize(items: QueueItem[]): QueueSummary {
  const waiting = items.filter(isWaiting);
  const errors = waiting
    .map((i) => ({ at: i.last_attempt_at ?? '', msg: i.scan_state === 'pending' ? i.scan_error : i.photo_error }))
    .filter((e): e is { at: string; msg: string } => !!e.msg)
    .sort((a, b) => b.at.localeCompare(a.at));
  return {
    waiting: waiting.length,
    scansWaiting: items.filter((i) => i.scan_state === 'pending').length,
    photosWaiting: items.filter((i) => i.scan_state === 'synced' && i.photo_state === 'pending').length,
    attention: items.filter(needsAttention).length,
    lastError: errors[0]?.msg ?? null,
  };
}

/** Put a refused scan / failed photo back to pending (Retry button). */
export function retried(i: QueueItem): QueueItem {
  return {
    ...i,
    scan_state: i.scan_state === 'rejected' ? 'pending' : i.scan_state,
    scan_error: i.scan_state === 'rejected' ? null : i.scan_error,
    scan_attempts: i.scan_state === 'rejected' ? 0 : i.scan_attempts,
    photo_state: i.photo_state === 'failed' ? 'pending' : i.photo_state,
    photo_error: i.photo_state === 'failed' ? null : i.photo_error,
    photo_attempts: i.photo_state === 'failed' ? 0 : i.photo_attempts,
  };
}

/** Queues written by the first release (one `state` + one `scan_synced` flag) are upgraded in place. */
export function migrateItem(raw: unknown): QueueItem | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.scan_id !== 'string' || typeof r.qr_token !== 'string') return null;
  if ('scan_state' in r) return raw as QueueItem;
  const synced = r.scan_synced === true;
  const failed = r.state === 'failed';
  const photo = typeof r.photo_uri === 'string' ? r.photo_uri : null;
  const attempts = typeof r.attempts === 'number' ? r.attempts : 0;
  const error = typeof r.error === 'string' ? r.error : null;
  return {
    scan_id: r.scan_id,
    qr_token: r.qr_token,
    room_id: String(r.room_id ?? ''),
    room_name: typeof r.room_name === 'string' ? r.room_name : null,
    floor: typeof r.floor === 'number' ? r.floor : null,
    scanned_at: String(r.scanned_at ?? new Date().toISOString()),
    checklist: Array.isArray(r.checklist) ? (r.checklist as ChecklistEntry[]) : [],
    photo_uri: photo,
    scan_state: synced ? 'synced' : failed ? 'rejected' : 'pending',
    scan_error: synced ? null : error,
    scan_attempts: synced ? attempts : attempts,
    photo_state: photo ? 'pending' : 'none',
    photo_error: null,
    photo_attempts: 0,
    last_attempt_at: null,
    created_at: String(r.created_at ?? new Date().toISOString()),
  };
}
