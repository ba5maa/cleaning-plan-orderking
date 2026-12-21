export type Frequency = 'daily' | 'weekdays' | 'weekly';
export type Status = 'due' | 'done' | 'overdue';

export interface Schedule {
  id: string;
  room_id: string;
  assigned_to: string;
  assigned_name: string | null;
  frequency: Frequency;
  days_of_week: number[] | null;
  window_start: string;
  window_end: string;
  is_active: boolean;
}
export interface Room {
  id: string;
  name: string;
  floor: number;
  qr_token: string;
  is_active: boolean;
  schedules: Schedule[];
}
export interface Staff {
  id: string;
  name: string;
  email: string | null;
}
export interface ScanItem {
  id: string;
  room_id: string;
  user_id: string;
  scanned_at: string;
  synced_at: string;
  checklist: { label: string; checked: boolean; note?: string }[];
  has_photo: boolean;
  photo_url: string | null;
  room: { id?: string; name: string; floor: number } | null;
  staff: { id?: string; name: string } | null;
}
export interface Paged<T> {
  items: T[];
  page: number;
  page_size: number;
  total: number;
  has_more: boolean;
}
export interface Occurrence {
  schedule_id: string;
  room_id: string;
  room_name: string;
  floor: number;
  staff_id: string;
  staff_name: string | null;
  date: string;
  window_start: string;
  window_end: string;
  status: Status;
}
export interface Summary {
  date: string;
  timezone: string;
  cleaningsToday: { count: number; items: { id: string; scanned_at: string; room_name: string; floor: number | null; staff_name: string }[] };
  overdue: { count: number; items: Occurrence[] };
  staffOnDuty: { count: number; items: { id: string; name: string | null; assigned: number; done: number; overdue: number; due: number }[] };
  occurrences: { total: number; done: number };
}
export interface AuditEntry {
  id: number;
  scan_id: string | null;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
  prev_hash: string;
  hash: string;
}
export interface ChainResult {
  valid: boolean;
  checked: number;
  head_hash?: string;
  broken_at_id?: number;
  reason?: string;
  verified_at: string;
}
export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: 'staff' | 'admin';
}

export interface ScanAuditEntry {
  id: number;
  action: string;
  actor_id: string | null;
  created_at: string;
  prev_hash: string;
  hash: string;
  intact: boolean;
}
export interface ScanDetail {
  scan: ScanItem;
  audit: ScanAuditEntry[];
  chain: { valid: boolean; checked: number; broken_at_id: number | null };
}
export interface OccurrenceFull extends Occurrence {
  window_start_at: string;
  window_end_at: string;
  frequency?: Frequency;
  days_of_week?: number[] | null;
  scan_id: string | null;
  scanned_at: string | null;
}
export interface RoomDetail {
  room: Room;
  last_cleaned: ScanItem | null;
  recent_scans: ScanItem[];
  today: OccurrenceFull[];
  overdue_history: OccurrenceFull[];
  history_days: number;
  history_from: string;
}
export interface StaffDetail {
  staff: { id: string; name: string; email: string | null; role: string };
  on_duty: boolean;
  today: OccurrenceFull[];
  rooms: { schedule_id: string; room_id: string; room_name: string | null; floor: number | null; frequency: Frequency; days_of_week: number[] | null; window_start: string; window_end: string; is_active: boolean }[];
  recent_scans: ScanItem[];
}
