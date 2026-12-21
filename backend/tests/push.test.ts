import { describe, expect, it } from 'vitest';
import { interpretTickets, messageFor, newlyOverdue, type ExpoTicket } from '../src/lib/push.js';
import type { OccurrenceView } from '../src/services/occurrences.js';

const NOW = Date.parse('2026-03-02T10:00:00Z');
const occ = (over: Partial<OccurrenceView> & { id?: string } = {}): OccurrenceView => ({
  localDate: '2026-03-02', startMs: NOW - 3 * 3600_000, endMs: NOW - 10 * 60_000, status: 'overdue', scan: null,
  schedule: { id: over.id ?? 's1', room_id: 'r1', assigned_to: 'u1', frequency: 'daily', days_of_week: null, window_start: '08:00:00', window_end: '09:50:00', is_active: true, created_at: '2026-01-01T00:00:00Z', rooms: { id: 'r1', name: 'Main Lobby', floor: 1, is_active: true }, profiles: { name: 'Sara' } },
  ...over,
}) as OccurrenceView;

describe('overdue push helpers', () => {
  it('only occurrences that ended recently and are still overdue are candidates', () => {
    const recent = occ();
    const old = occ({ endMs: NOW - 5 * 3600_000 });
    const done = occ({ status: 'done' });
    const due = occ({ status: 'due', endMs: NOW + 600_000 });
    expect(newlyOverdue([recent, old, done, due], NOW, 2 * 3600_000)).toEqual([recent]);
  });

  it('builds one message per token, carrying the room id so a tap can open it', () => {
    const m = messageFor(occ(), 'ExponentPushToken[abc]');
    expect(m).toMatchObject({ to: 'ExponentPushToken[abc]', title: 'Main Lobby is overdue', data: { roomId: 'r1', scheduleId: 's1', date: '2026-03-02', kind: 'overdue' }, channelId: 'overdue' });
    expect(m.body).toContain('08:00-09:50');
  });

  it('interprets Expo tickets: counts delivered, collects dead tokens, reports errors without throwing', () => {
    const msgs = ['ExponentPushToken[a]', 'ExponentPushToken[b]', 'ExponentPushToken[c]'].map((t) => messageFor(occ(), t));
    const tickets: ExpoTicket[] = [{ status: 'ok' }, { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }, { status: 'error', message: 'rate limited', details: { error: 'MessageRateExceeded' } }];
    const out = interpretTickets(msgs, tickets);
    expect(out.delivered).toBe(1);
    expect(out.deadTokens).toEqual(['ExponentPushToken[b]']);
    expect(out.errors).toHaveLength(2);
    expect(interpretTickets(msgs, []).errors).toHaveLength(3); // missing tickets are errors, not crashes
  });
});
