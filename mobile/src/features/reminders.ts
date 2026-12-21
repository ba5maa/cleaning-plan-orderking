import type { RoomView } from './rooms';

export const REMINDER_PREFIX = 'overdue:';

export interface PlannedReminder {
  id: string;
  roomId: string;
  scheduleId: string;
  roomName: string;
  body: string;
  at: Date;
}

export interface ReminderPlan {
  schedule: PlannedReminder[]; // new ones to create
  cancel: string[]; // scheduled ids that are no longer wanted (room scanned, window changed, past)
  keep: string[];
}

const idFor = (r: Pick<RoomView, 'schedule_id' | 'date'>): string => `${REMINDER_PREFIX}${r.schedule_id}:${r.date}`;

/**
 * Pure planner for the on-device fallback: a reminder at the window end of every occurrence that is still "due"
 * (not scanned, nothing queued for it). Scanning cancels it because the room stops being "due".
 */
export function planLocalReminders(rooms: RoomView[], scheduledIds: string[], nowMs: number): ReminderPlan {
  const want = new Map<string, PlannedReminder>();
  for (const r of rooms) {
    const end = Date.parse(r.window_end_at);
    if (r.shownStatus !== 'due' || !(end > nowMs)) continue;
    want.set(idFor(r), { id: idFor(r), roomId: r.room_id, scheduleId: r.schedule_id, roomName: r.room_name, at: new Date(end), body: `Floor ${r.floor}: not cleaned by ${r.window_end}. Scan the room's QR code when you are there.` });
  }
  const have = new Set(scheduledIds);
  return {
    schedule: [...want.values()].filter((w) => !have.has(w.id)),
    cancel: scheduledIds.filter((id) => id.startsWith(REMINDER_PREFIX) && !want.has(id)),
    keep: scheduledIds.filter((id) => want.has(id)),
  };
}
