import { HttpError } from '../lib/errors.js';
import type { ScanInput } from '../lib/schemas.js';
import { admin, unwrap } from '../lib/supabase.js';
import type { RoomRow, ScanRow } from '../types.js';
import { signPhotoUrls } from './storage.js';

export const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

export interface SubmitResult {
  scan: ScanRow;
  duplicate: boolean;
}

/**
 * Idempotent on scan_id:
 *  1. an existing scan id is returned as-is (a replay never creates a second cleaning,
 *     and keeps working even if the room was deactivated since);
 *  2. otherwise the QR token is resolved, the timestamp sanity-checked, and
 *     create_scan() inserts scan + audit row atomically (ON CONFLICT DO NOTHING covers races).
 * synced_at is always the SERVER clock.
 */
export async function submitScan(userId: string, input: ScanInput, nowMs = Date.now()): Promise<SubmitResult> {
  const existing = unwrap(await admin.from('scans').select('*').eq('id', input.scan_id).maybeSingle<ScanRow>(), 'scan lookup');
  if (existing) {
    if (existing.user_id !== userId) throw new HttpError(409, 'This scan_id belongs to another user', 'scan_id_conflict');
    return { scan: existing, duplicate: true };
  }

  if (Date.parse(input.scanned_at) > nowMs + FUTURE_TOLERANCE_MS) {
    throw new HttpError(400, 'scanned_at is more than 5 minutes in the future - check the device clock', 'scanned_at_in_future');
  }

  const room = unwrap(
    await admin.from('rooms').select('id,name,floor,is_active').eq('qr_token', input.qr_token).maybeSingle<Pick<RoomRow, 'id' | 'name' | 'floor' | 'is_active'>>(),
    'room lookup',
  );
  if (!room) throw new HttpError(404, 'Unknown QR code: no room matches this code (it may have been regenerated)', 'unknown_qr');
  if (!room.is_active) throw new HttpError(409, `Room "${room.name}" is inactive and cannot be cleaned right now`, 'room_inactive');

  const res = unwrap(
    await admin.rpc('create_scan', {
      p_id: input.scan_id,
      p_room_id: room.id,
      p_user_id: userId,
      p_scanned_at: input.scanned_at,
      p_checklist: input.checklist,
    }),
    'create_scan',
  ) as { created: boolean; scan: ScanRow };

  if (res.scan.user_id !== userId) throw new HttpError(409, 'This scan_id belongs to another user', 'scan_id_conflict');
  return { scan: res.scan, duplicate: !res.created };
}

export interface ScanView extends Omit<ScanRow, 'photo_path'> {
  has_photo: boolean;
  photo_url: string | null;
  room: { id: string; name: string; floor: number } | null;
  staff: { id: string; name: string } | null;
}

interface ScanJoined extends ScanRow {
  rooms: { name: string; floor: number } | null;
  profiles: { name: string } | null;
}

export const SCAN_SELECT = '*, rooms(name,floor), profiles:user_id(name)';

/** Shape DB rows for clients: signed photo URL on read, never the raw storage path. */
export async function toScanViews(rows: ScanJoined[]): Promise<ScanView[]> {
  const urls = await signPhotoUrls(rows.map((r) => r.photo_path));
  return rows.map(({ photo_path, rooms, profiles, ...rest }) => ({
    ...rest,
    has_photo: !!photo_path,
    photo_url: photo_path ? (urls.get(photo_path) ?? null) : null,
    room: rooms ? { id: rest.room_id, name: rooms.name, floor: rooms.floor } : null,
    staff: profiles ? { id: rest.user_id, name: profiles.name } : null,
  }));
}
