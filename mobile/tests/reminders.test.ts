import { describe, expect, it } from 'vitest';
import { planLocalReminders, REMINDER_PREFIX } from '../src/features/reminders';
import type { RoomView } from '../src/features/rooms';

const NOW = Date.parse('2026-03-02T08:00:00Z');
const room = (id: string, over: Partial<RoomView> = {}): RoomView => ({
  schedule_id: id, room_id: `room-${id}`, room_name: `Room ${id}`, floor: 1, date: '2026-03-02', window_start: '08:00', window_end: '10:00',
  window_start_at: '2026-03-02T06:00:00Z', window_end_at: '2026-03-02T08:30:00Z', status: 'due', scan_id: null, scanned_at: null, shownStatus: 'due', pending: null, ...over,
});

describe('local overdue reminders (fallback)', () => {
  it('schedules one reminder per still-due occurrence at its window end', () => {
    const plan = planLocalReminders([room('a'), room('b')], [], NOW);
    expect(plan.schedule.map((r) => r.id)).toEqual([`${REMINDER_PREFIX}a:2026-03-02`, `${REMINDER_PREFIX}b:2026-03-02`]);
    expect(plan.schedule[0]?.at.toISOString()).toBe('2026-03-02T08:30:00.000Z');
    expect(plan.schedule[0]?.roomId).toBe('room-a');
  });

  it('does not schedule rooms that are done, overdue already, or whose window already ended', () => {
    const plan = planLocalReminders([room('done', { shownStatus: 'done' }), room('late', { shownStatus: 'overdue' }), room('past', { window_end_at: '2026-03-02T07:00:00Z' })], [], NOW);
    expect(plan.schedule).toEqual([]);
  });

  it('cancels the reminder once the room is scanned (status stops being due) and keeps the others', () => {
    const ids = [`${REMINDER_PREFIX}a:2026-03-02`, `${REMINDER_PREFIX}b:2026-03-02`];
    const plan = planLocalReminders([room('a', { shownStatus: 'done' }), room('b')], ids, NOW);
    expect(plan.cancel).toEqual([ids[0]]);
    expect(plan.keep).toEqual([ids[1]]);
    expect(plan.schedule).toEqual([]);
  });

  it('is idempotent: running again with its own result changes nothing', () => {
    const first = planLocalReminders([room('a')], [], NOW);
    const second = planLocalReminders([room('a')], first.schedule.map((r) => r.id), NOW);
    expect(second.schedule).toEqual([]);
    expect(second.cancel).toEqual([]);
  });

  it('never cancels notifications that are not ours', () => {
    const plan = planLocalReminders([], ['something-else', `${REMINDER_PREFIX}old:2026-03-01`], NOW);
    expect(plan.cancel).toEqual([`${REMINDER_PREFIX}old:2026-03-01`]);
  });

  it('with remote push active the caller passes no rooms, so every local reminder is cancelled (no double alerts)', () => {
    const plan = planLocalReminders([], [`${REMINDER_PREFIX}a:2026-03-02`], NOW);
    expect(plan.cancel).toHaveLength(1);
  });
});
