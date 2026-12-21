export type Role = 'staff' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface ProfileRow {
  id: string;
  email: string | null;
  name: string;
  role: Role;
}

export interface RoomRow {
  id: string;
  name: string;
  floor: number;
  qr_token: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ScheduleRow {
  id: string;
  room_id: string;
  assigned_to: string;
  frequency: 'daily' | 'weekdays' | 'weekly';
  days_of_week: number[] | null;
  window_start: string;
  window_end: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ChecklistItem {
  label: string;
  checked: boolean;
  note?: string;
}

export interface ScanRow {
  id: string;
  room_id: string;
  user_id: string;
  scanned_at: string;
  synced_at: string;
  checklist: ChecklistItem[];
  photo_path: string | null;
  created_at: string;
}
