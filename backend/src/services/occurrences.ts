import { config } from '../config.js';
import { admin, fetchAll } from '../lib/supabase.js';
import {
  occurrencesBetween,
  occurrencesForToday,
  type Occurrence,
  type ScanLike,
  type ScheduleLike,
} from '../lib/status.js';
import { addDays, localDateOf, startOfLocalDayMs, type LocalDate } from '../lib/tz.js';

export interface ScheduleWithRefs extends ScheduleLike {
  rooms: { id: string; name: string; floor: number; is_active: boolean };
  profiles: { name: string } | null;
}

const TZ = config.APP_TIMEZONE;

export const todayLocal = (nowMs = Date.now()): LocalDate => localDateOf(nowMs, TZ);

async function loadSchedules(filter: { userId?: string; roomId?: string; staffId?: string }): Promise<ScheduleWithRefs[]> {
  return fetchAll<ScheduleWithRefs>((from, to) => {
    let q = admin
      .from('cleaning_schedules')
      .select('id,room_id,assigned_to,frequency,days_of_week,window_start,window_end,is_active,created_at, rooms!inner(id,name,floor,is_active), profiles:assigned_to(name)')
      .eq('is_active', true)
      .eq('rooms.is_active', true);
    if (filter.userId) q = q.eq('assigned_to', filter.userId);
    if (filter.staffId) q = q.eq('assigned_to', filter.staffId);
    if (filter.roomId) q = q.eq('room_id', filter.roomId);
    return q.order('id').range(from, to).overrideTypes<ScheduleWithRefs[], { merge: false }>();
  }, 'schedules');
}

async function loadScans(roomIds: string[], fromMs: number, toMs: number): Promise<ScanLike[]> {
  if (roomIds.length === 0) return [];
  return fetchAll<ScanLike>(
    (from, to) =>
      admin
        .from('scans')
        .select('id,room_id,user_id,scanned_at')
        .in('room_id', roomIds)
        .gte('scanned_at', new Date(fromMs).toISOString())
        .lt('scanned_at', new Date(toMs).toISOString())
        .order('scanned_at')
        .range(from, to)
        .overrideTypes<ScanLike[], { merge: false }>(),
    'scans',
  );
}

export interface OccurrenceView extends Occurrence {
  schedule: ScheduleWithRefs;
}

/** Occurrences whose start day is in [from, to]. Scans are fetched with a day of slack either side. */
export async function loadOccurrences(
  from: LocalDate,
  to: LocalDate,
  filter: { roomId?: string; staffId?: string } = {},
  nowMs = Date.now(),
): Promise<OccurrenceView[]> {
  const schedules = await loadSchedules(filter);
  const scans = await loadScans(
    [...new Set(schedules.map((s) => s.room_id))],
    startOfLocalDayMs(addDays(from, -1), TZ),
    startOfLocalDayMs(addDays(to, 3), TZ),
  );
  return occurrencesBetween(schedules, scans, from, to, nowMs, TZ) as OccurrenceView[];
}

export async function loadTodayFor(userId: string | null, nowMs = Date.now()): Promise<OccurrenceView[]> {
  const today = todayLocal(nowMs);
  const schedules = await loadSchedules(userId ? { userId } : {});
  const scans = await loadScans(
    [...new Set(schedules.map((s) => s.room_id))],
    startOfLocalDayMs(addDays(today, -2), TZ),
    startOfLocalDayMs(addDays(today, 3), TZ),
  );
  return occurrencesForToday(schedules, scans, today, nowMs, TZ) as OccurrenceView[];
}

export function toOccurrenceDto(o: OccurrenceView) {
  return {
    schedule_id: o.schedule.id,
    room_id: o.schedule.room_id,
    room_name: o.schedule.rooms.name,
    floor: o.schedule.rooms.floor,
    staff_id: o.schedule.assigned_to,
    staff_name: o.schedule.profiles?.name ?? null,
    frequency: o.schedule.frequency,
    days_of_week: o.schedule.days_of_week,
    date: o.localDate,
    window_start: o.schedule.window_start.slice(0, 5),
    window_end: o.schedule.window_end.slice(0, 5),
    window_start_at: new Date(o.startMs).toISOString(),
    window_end_at: new Date(o.endMs).toISOString(),
    status: o.status,
    scan_id: o.scan?.id ?? null,
    scanned_at: o.scan?.scanned_at ?? null,
  };
}
export type OccurrenceDto = ReturnType<typeof toOccurrenceDto>;
