import {
  addDays,
  compareLocalDates,
  formatLocalDate,
  isoWeekday,
  parseTime,
  zonedToUtcMs,
  type LocalDate,
} from './tz.js';

export type Frequency = 'daily' | 'weekdays' | 'weekly';
export type OccurrenceStatus = 'due' | 'done' | 'overdue';

export interface ScheduleLike {
  id: string;
  room_id: string;
  assigned_to: string;
  frequency: Frequency;
  days_of_week: number[] | null;
  window_start: string; // 'HH:MM' or 'HH:MM:SS', local wall clock
  window_end: string;
  is_active: boolean;
  created_at: string; // ISO
}

export interface ScanLike {
  id: string;
  room_id: string;
  user_id: string;
  scanned_at: string; // ISO
}

export interface Occurrence {
  schedule: ScheduleLike;
  localDate: string; // YYYY-MM-DD, the local day the window STARTS on
  startMs: number;
  endMs: number;
  status: OccurrenceStatus;
  scan: ScanLike | null;
}

/** Does this schedule have an occurrence starting on the given local day? */
export function occursOn(schedule: Pick<ScheduleLike, 'frequency' | 'days_of_week'>, date: LocalDate): boolean {
  const wd = isoWeekday(date);
  switch (schedule.frequency) {
    case 'daily':
      return true;
    case 'weekdays':
      return wd <= 5;
    case 'weekly':
      return (schedule.days_of_week ?? []).includes(wd);
  }
}

/** UTC bounds of the occurrence starting on `date`. end < start means it crosses midnight. */
export function windowBounds(
  schedule: Pick<ScheduleLike, 'window_start' | 'window_end'>,
  date: LocalDate,
  tz: string,
): { startMs: number; endMs: number } {
  const s = parseTime(schedule.window_start);
  const e = parseTime(schedule.window_end);
  const crossesMidnight = e.h * 60 + e.m < s.h * 60 + s.m;
  const startMs = zonedToUtcMs(date, s.h, s.m, tz);
  const endMs = zonedToUtcMs(crossesMidnight ? addDays(date, 1) : date, e.h, e.m, tz);
  return { startMs, endMs };
}

/**
 * done    - the ASSIGNED user scanned this room at a scanned_at inside [start, end] (inclusive)
 * overdue - not done and the window has ended
 * due     - not done and the window has not ended yet (upcoming or in progress)
 * Scans are judged by scanned_at (device time of the scan), never synced_at, so an
 * offline scan that syncs hours later still counts. A scan outside the window does not count.
 */
export function statusOf(
  schedule: ScheduleLike,
  startMs: number,
  endMs: number,
  scans: readonly ScanLike[],
  nowMs: number,
): { status: OccurrenceStatus; scan: ScanLike | null } {
  let hit: ScanLike | null = null;
  for (const s of scans) {
    if (s.room_id !== schedule.room_id || s.user_id !== schedule.assigned_to) continue;
    const t = Date.parse(s.scanned_at);
    if (t >= startMs && t <= endMs && (!hit || t < Date.parse(hit.scanned_at))) hit = s;
  }
  if (hit) return { status: 'done', scan: hit };
  return { status: nowMs > endMs ? 'overdue' : 'due', scan: null };
}

/**
 * All occurrences whose START day lies in [from, to] (inclusive), for active schedules.
 * An occurrence whose window ended before the schedule was created is skipped (a brand
 * new schedule is never retroactively "missed").
 */
export function occurrencesBetween(
  schedules: readonly ScheduleLike[],
  scans: readonly ScanLike[],
  from: LocalDate,
  to: LocalDate,
  nowMs: number,
  tz: string,
): Occurrence[] {
  const out: Occurrence[] = [];
  for (const schedule of schedules) {
    if (!schedule.is_active) continue;
    const createdMs = Date.parse(schedule.created_at);
    for (let day = from; compareLocalDates(day, to) <= 0; day = addDays(day, 1)) {
      if (!occursOn(schedule, day)) continue;
      const { startMs, endMs } = windowBounds(schedule, day, tz);
      if (endMs < createdMs) continue;
      const { status, scan } = statusOf(schedule, startMs, endMs, scans, nowMs);
      out.push({ schedule, localDate: formatLocalDate(day), startMs, endMs, status, scan });
    }
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}

/**
 * "Today" for a staff member: occurrences starting today, plus yesterday's occurrence if it
 * crosses midnight and is still running.
 */
export function occurrencesForToday(
  schedules: readonly ScheduleLike[],
  scans: readonly ScanLike[],
  today: LocalDate,
  nowMs: number,
  tz: string,
): Occurrence[] {
  const yesterday = addDays(today, -1);
  const spill = occurrencesBetween(schedules, scans, yesterday, yesterday, nowMs, tz).filter((o) => o.endMs > nowMs);
  return [...spill, ...occurrencesBetween(schedules, scans, today, today, nowMs, tz)];
}
