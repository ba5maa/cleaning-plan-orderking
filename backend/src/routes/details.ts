import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { uuid } from '../lib/schemas.js';
import { admin, unwrap } from '../lib/supabase.js';
import { addDays, formatLocalDate } from '../lib/tz.js';
import { adminOnly } from '../plugins/auth.js';
import { loadOccurrences, loadTodayFor, toOccurrenceDto, todayLocal } from '../services/occurrences.js';
import { SCAN_SELECT, toScanViews } from '../services/scans.js';
import type { ProfileRow, ScanRow } from '../types.js';
import { ROOM_SELECT, shapeRoom, type RoomWithSchedules } from './rooms.js';

type JoinedScan = ScanRow & { rooms: { name: string; floor: number } | null; profiles: { name: string } | null };
const HISTORY_DAYS = 14;

async function recentScans(filter: { roomId?: string; staffId?: string }, limit = 10) {
  let q = admin.from('scans').select(SCAN_SELECT).order('scanned_at', { ascending: false }).limit(limit);
  if (filter.roomId) q = q.eq('room_id', filter.roomId);
  if (filter.staffId) q = q.eq('user_id', filter.staffId);
  return toScanViews(unwrap(await q.overrideTypes<JoinedScan[], { merge: false }>(), 'recent scans'));
}

/** Detail views for the admin dashboard panels: one room, one staff member. */
export async function detailRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get('/rooms/:id', { onRequest: adminOnly, schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const row = unwrap(await admin.from('rooms').select(ROOM_SELECT).eq('id', req.params.id).maybeSingle<RoomWithSchedules>(), 'room lookup');
    if (!row) throw new HttpError(404, 'Room not found', 'room_not_found');
    const today = todayLocal();
    const [recent, today_, history] = await Promise.all([
      recentScans({ roomId: row.id }),
      loadTodayFor(null).then((all) => all.filter((o) => o.schedule.room_id === row.id).map(toOccurrenceDto)),
      loadOccurrences(addDays(today, -(HISTORY_DAYS - 1)), today, { roomId: row.id }),
    ]);
    return {
      room: shapeRoom(row),
      last_cleaned: recent[0] ?? null,
      recent_scans: recent,
      today: today_,
      overdue_history: history.filter((o) => o.status === 'overdue').map(toOccurrenceDto).reverse(),
      history_days: HISTORY_DAYS,
      history_from: formatLocalDate(addDays(today, -(HISTORY_DAYS - 1))),
    };
  });

  r.get('/staff/:id', { onRequest: adminOnly, schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const staff = unwrap(await admin.from('profiles').select('id,name,email,role').eq('id', req.params.id).maybeSingle<Pick<ProfileRow, 'id' | 'name' | 'email' | 'role'>>(), 'staff lookup');
    if (!staff) throw new HttpError(404, 'Staff member not found', 'staff_not_found');
    type Sched = { id: string; room_id: string; frequency: string; days_of_week: number[] | null; window_start: string; window_end: string; is_active: boolean; rooms: { name: string; floor: number; is_active: boolean } | null };
    const schedules = unwrap(
      await admin.from('cleaning_schedules').select('id,room_id,frequency,days_of_week,window_start,window_end,is_active, rooms(name,floor,is_active)').eq('assigned_to', staff.id).order('window_start').overrideTypes<Sched[], { merge: false }>(),
      'staff schedules',
    );
    const [recent, today] = await Promise.all([recentScans({ staffId: staff.id }), loadTodayFor(staff.id)]);
    const todays = today.map(toOccurrenceDto);
    return {
      staff,
      on_duty: todays.length > 0,
      today: todays,
      rooms: schedules.map((s) => ({ schedule_id: s.id, room_id: s.room_id, room_name: s.rooms?.name ?? null, floor: s.rooms?.floor ?? null, frequency: s.frequency, days_of_week: s.days_of_week, window_start: s.window_start.slice(0, 5), window_end: s.window_end.slice(0, 5), is_active: s.is_active && !!s.rooms?.is_active })),
      recent_scans: recent,
    };
  });
}
