import type { OccurrenceView } from '../services/occurrences.js';

/** Pure helpers for the overdue push job (unit tested; no I/O). */

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: { roomId: string; scheduleId: string; date: string; kind: 'overdue' };
  sound: 'default';
  priority: 'high';
  channelId: 'overdue';
}

/** Occurrences that became overdue recently (window ended within `lookbackMs`) - a restart never re-alerts old misses. */
export function newlyOverdue(occurrences: OccurrenceView[], nowMs: number, lookbackMs: number): OccurrenceView[] {
  return occurrences.filter((o) => o.status === 'overdue' && o.endMs <= nowMs && nowMs - o.endMs <= lookbackMs);
}

export function messageFor(o: OccurrenceView, token: string): PushMessage {
  const end = o.schedule.window_end.slice(0, 5);
  return {
    to: token,
    title: `${o.schedule.rooms.name} is overdue`,
    body: `Floor ${o.schedule.rooms.floor}: the ${o.schedule.window_start.slice(0, 5)}-${end} cleaning was not scanned. Tap to open the room.`,
    data: { roomId: o.schedule.room_id, scheduleId: o.schedule.id, date: o.localDate, kind: 'overdue' },
    sound: 'default',
    priority: 'high',
    channelId: 'overdue',
  };
}

export interface ExpoTicket {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

export interface TicketOutcome {
  delivered: number;
  /** tokens Expo says no longer exist (app uninstalled / token rotated): delete them */
  deadTokens: string[];
  errors: string[];
}

export function interpretTickets(messages: PushMessage[], tickets: ExpoTicket[]): TicketOutcome {
  const out: TicketOutcome = { delivered: 0, deadTokens: [], errors: [] };
  messages.forEach((m, i) => {
    const t = tickets[i];
    if (!t) out.errors.push(`${m.to}: no ticket returned`);
    else if (t.status === 'ok') out.delivered++;
    else {
      if (t.details?.error === 'DeviceNotRegistered') out.deadTokens.push(m.to);
      out.errors.push(`${m.to}: ${t.details?.error ?? t.message ?? 'unknown error'}`);
    }
  });
  return out;
}
