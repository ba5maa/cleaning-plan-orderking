export type Role = 'staff' | 'admin';
export type Status = 'due' | 'done' | 'overdue';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface Session {
  token: string;
  expiresAt: number; // epoch seconds
  user: User;
}

export interface RoomItem {
  schedule_id: string;
  room_id: string;
  room_name: string;
  floor: number;
  date: string;
  frequency?: 'daily' | 'weekdays' | 'weekly';
  days_of_week?: number[] | null;
  staff_name?: string | null;
  window_start: string;
  window_end: string;
  window_start_at: string;
  window_end_at: string;
  status: Status;
  scan_id: string | null;
  scanned_at: string | null;
}

export interface ChecklistEntry {
  label: string;
  checked: boolean;
  note?: string;
}

export interface ScanRecord {
  id: string;
  room_id: string;
  scanned_at: string;
  synced_at: string;
  checklist: ChecklistEntry[];
  has_photo: boolean;
  photo_url: string | null;
  room: { id: string; name: string; floor: number } | null;
}

export interface ScanPage {
  items: ScanRecord[];
  page: number;
  page_size: number;
  total: number;
  has_more: boolean;
}

export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string;
  code?: string;
}

/** Step 1 of an item: the scan row on the server. */
export type ScanState = 'pending' | 'synced' | 'rejected';
/** Step 2: the proof photo. `none` = no photo was taken. */
export type PhotoState = 'none' | 'pending' | 'uploaded' | 'failed';

/**
 * One cleaning waiting on this device. scan_id is the idempotency key shared with the server.
 * The scan and the photo are two independent, idempotent steps, each with its own state, error and
 * attempt counter. An item is complete (and leaves the queue) only when the scan is synced AND the
 * photo is uploaded or was never taken.
 */
export interface QueueItem {
  scan_id: string;
  qr_token: string;
  room_id: string;
  room_name: string | null;
  floor: number | null;
  scanned_at: string;
  checklist: ChecklistEntry[];
  photo_uri: string | null;
  scan_state: ScanState;
  scan_error: string | null;
  scan_attempts: number;
  photo_state: PhotoState;
  photo_error: string | null;
  photo_attempts: number;
  last_attempt_at: string | null;
  created_at: string;
}
