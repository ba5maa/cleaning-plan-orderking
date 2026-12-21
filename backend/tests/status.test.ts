import { describe, expect, it } from 'vitest';
import {
  occurrencesBetween,
  occurrencesForToday,
  occursOn,
  windowBounds,
  type ScanLike,
  type ScheduleLike,
} from '../src/lib/status.js';
import { localDateOf, parseLocalDate, zonedToUtcMs } from '../src/lib/tz.js';

const TZ = 'Africa/Cairo';
// 2026-03-02 is a Monday. Cairo is UTC+2 (no DST in early March).
const MON = parseLocalDate('2026-03-02');
const at = (iso: string): number => Date.parse(iso);

const base: ScheduleLike = {
  id: 's1',
  room_id: 'r1',
  assigned_to: 'u1',
  frequency: 'daily',
  days_of_week: null,
  window_start: '08:00:00',
  window_end: '10:00:00',
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
};
const scan = (iso: string, over: Partial<ScanLike> = {}): ScanLike => ({
  id: crypto.randomUUID(),
  room_id: 'r1',
  user_id: 'u1',
  scanned_at: iso,
  ...over,
});

describe('timezone conversion', () => {
  it('converts Cairo wall clock to UTC', () => {
    expect(zonedToUtcMs(MON, 8, 0, TZ)).toBe(at('2026-03-02T06:00:00Z'));
  });
  it('derives the local day across the UTC boundary', () => {
    // 22:30Z on Monday is already 00:30 Tuesday in Cairo
    expect(localDateOf(at('2026-03-02T22:30:00Z'), TZ)).toEqual({ y: 2026, m: 3, d: 3 });
  });
  it('follows DST changes (Cairo is UTC+3 in summer)', () => {
    expect(zonedToUtcMs(parseLocalDate('2026-07-01'), 8, 0, TZ)).toBe(at('2026-07-01T05:00:00Z'));
  });
});

describe('frequency', () => {
  it('daily always, weekdays Mon-Fri, weekly on listed ISO days', () => {
    const sat = parseLocalDate('2026-03-07');
    expect(occursOn({ frequency: 'daily', days_of_week: null }, sat)).toBe(true);
    expect(occursOn({ frequency: 'weekdays', days_of_week: null }, sat)).toBe(false);
    expect(occursOn({ frequency: 'weekdays', days_of_week: null }, MON)).toBe(true);
    expect(occursOn({ frequency: 'weekly', days_of_week: [1, 3] }, MON)).toBe(true);
    expect(occursOn({ frequency: 'weekly', days_of_week: [2] }, MON)).toBe(false);
  });
});

describe('status', () => {
  const now = (iso: string): number => at(iso);

  it('is due before and during the window with no scan', () => {
    const [o] = occurrencesBetween([base], [], MON, MON, now('2026-03-02T05:00:00Z'), TZ);
    expect(o?.status).toBe('due');
    const [o2] = occurrencesBetween([base], [], MON, MON, now('2026-03-02T07:00:00Z'), TZ);
    expect(o2?.status).toBe('due');
  });

  it('is overdue once the window ended without a scan', () => {
    const [o] = occurrencesBetween([base], [], MON, MON, now('2026-03-02T08:01:00Z'), TZ);
    expect(o?.status).toBe('overdue');
  });

  it('is done when the assigned user scans inside the window (inclusive bounds)', () => {
    for (const t of ['2026-03-02T06:00:00Z', '2026-03-02T07:15:00Z', '2026-03-02T08:00:00Z']) {
      const [o] = occurrencesBetween([base], [scan(t)], MON, MON, now('2026-03-02T12:00:00Z'), TZ);
      expect(o?.status, t).toBe('done');
    }
  });

  it('does not count a scan slightly outside the window', () => {
    const early = scan('2026-03-02T05:59:00Z');
    const late = scan('2026-03-02T08:00:01Z');
    const [o] = occurrencesBetween([base], [early, late], MON, MON, now('2026-03-02T12:00:00Z'), TZ);
    expect(o?.status).toBe('overdue');
  });

  it('ignores scans by someone else or in another room', () => {
    const other = scan('2026-03-02T07:00:00Z', { user_id: 'u2' });
    const elsewhere = scan('2026-03-02T07:00:00Z', { room_id: 'r2' });
    const [o] = occurrencesBetween([base], [other, elsewhere], MON, MON, now('2026-03-02T12:00:00Z'), TZ);
    expect(o?.status).toBe('overdue');
  });

  it('judges by scanned_at, so a late-synced offline scan still counts', () => {
    // scanned at 07:00Z (inside); the server only received it a day later - irrelevant here.
    const [o] = occurrencesBetween([base], [scan('2026-03-02T07:00:00Z')], MON, MON, now('2026-03-03T12:00:00Z'), TZ);
    expect(o?.status).toBe('done');
  });

  it('skips inactive schedules and windows that ended before the schedule existed', () => {
    expect(occurrencesBetween([{ ...base, is_active: false }], [], MON, MON, now('2026-03-02T12:00:00Z'), TZ)).toHaveLength(0);
    const fresh = { ...base, created_at: '2026-03-02T09:00:00Z' }; // created after the 08:00Z window end
    expect(occurrencesBetween([fresh], [], MON, MON, now('2026-03-02T12:00:00Z'), TZ)).toHaveLength(0);
  });
});

describe('windows crossing midnight', () => {
  const night: ScheduleLike = { ...base, window_start: '22:00:00', window_end: '02:00:00' };

  it('ends on the next local day', () => {
    const { startMs, endMs } = windowBounds(night, MON, TZ);
    expect(startMs).toBe(at('2026-03-02T20:00:00Z'));
    expect(endMs).toBe(at('2026-03-03T00:00:00Z'));
  });

  it('counts a scan after midnight toward the occurrence that started the day before', () => {
    const s = scan('2026-03-02T22:30:00Z'); // 00:30 Tuesday Cairo
    const [o] = occurrencesBetween([night], [s], MON, MON, at('2026-03-03T10:00:00Z'), TZ);
    expect(o?.status).toBe('done');
  });

  it('shows yesterday\'s still-running occurrence in "today"', () => {
    const tue = parseLocalDate('2026-03-03');
    const list = occurrencesForToday([night], [], tue, at('2026-03-02T22:10:00Z') /* 00:10 Tue */, TZ);
    expect(list.map((o) => o.localDate)).toEqual(['2026-03-02', '2026-03-03']);
    expect(list[0]?.status).toBe('due');
    // after 02:00 the spill no longer appears
    const later = occurrencesForToday([night], [], tue, at('2026-03-03T08:00:00Z'), TZ);
    expect(later.map((o) => o.localDate)).toEqual(['2026-03-03']);
  });
});
