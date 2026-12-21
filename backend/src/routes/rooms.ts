import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../lib/audit.js';
import { HttpError } from '../lib/errors.js';
import { checkScheduleShape, scheduleBody, timeHHMM, uuid } from '../lib/schemas.js';
import { admin, unwrap } from '../lib/supabase.js';
import { adminOnly, anyUser, currentUser } from '../plugins/auth.js';
import { loadTodayFor, toOccurrenceDto } from '../services/occurrences.js';
import type { RoomRow, ScheduleRow } from '../types.js';

const newToken = (): string => randomBytes(32).toString('base64url'); // 256 bits, url-safe

const isUniqueViolation = (e: unknown): boolean => (e as { code?: string } | null)?.code === '23505';

export interface RoomWithSchedules extends RoomRow {
  cleaning_schedules: (ScheduleRow & { profiles: { name: string } | null })[];
}

export function shapeRoom(r: RoomWithSchedules) {
  const { cleaning_schedules, ...room } = r;
  return {
    ...room,
    schedules: cleaning_schedules
      .map((s) => ({
        id: s.id,
        room_id: s.room_id,
        assigned_to: s.assigned_to,
        assigned_name: s.profiles?.name ?? null,
        frequency: s.frequency,
        days_of_week: s.days_of_week,
        window_start: s.window_start.slice(0, 5),
        window_end: s.window_end.slice(0, 5),
        is_active: s.is_active,
      }))
      .sort((a, b) => a.window_start.localeCompare(b.window_start)),
  };
}

export const ROOM_SELECT = '*, cleaning_schedules(*, profiles:assigned_to(name))';

export async function roomRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  // Staff: today's occurrences for their own schedules (no qr_token is ever returned here).
  r.get('/rooms/my', { onRequest: anyUser }, async (req) => {
    const user = currentUser(req);
    const items = (await loadTodayFor(user.id)).map(toOccurrenceDto);
    return { items };
  });

  r.get('/rooms', { onRequest: adminOnly }, async () => {
    const rows = unwrap(
      await admin.from('rooms').select(ROOM_SELECT).order('floor').order('name').overrideTypes<RoomWithSchedules[], { merge: false }>(),
      'rooms list',
    );
    return { items: rows.map(shapeRoom) };
  });

  r.post('/rooms', { onRequest: adminOnly, schema: { body: z.object({ name: z.string().trim().min(1).max(100), floor: z.number().int().min(-5).max(200) }) } }, async (req, reply) => {
    const res = await admin.from('rooms').insert({ ...req.body, qr_token: newToken() }).select(ROOM_SELECT).single<RoomWithSchedules>();
    if (isUniqueViolation(res.error)) throw new HttpError(409, 'A room with this name already exists on that floor', 'room_exists');
    const room = unwrap(res, 'room insert');
    await audit('room.created', currentUser(req).id, { room_id: room.id, name: room.name, floor: room.floor });
    return reply.code(201).send({ room: shapeRoom(room) });
  });

  r.patch(
    '/rooms/:id',
    {
      onRequest: adminOnly,
      schema: {
        params: z.object({ id: uuid }),
        body: z
          .object({
            name: z.string().trim().min(1).max(100).optional(),
            floor: z.number().int().min(-5).max(200).optional(),
            is_active: z.boolean().optional(),
            regenerate_qr: z.literal(true).optional(),
          })
          .refine((b) => Object.keys(b).length > 0, 'Nothing to update'),
      },
    },
    async (req) => {
      const { regenerate_qr, ...fields } = req.body;
      const patch: Record<string, unknown> = { ...fields };
      if (regenerate_qr) patch.qr_token = newToken();
      const res = await admin.from('rooms').update(patch).eq('id', req.params.id).select(ROOM_SELECT).maybeSingle<RoomWithSchedules>();
      if (isUniqueViolation(res.error)) throw new HttpError(409, 'A room with this name already exists on that floor', 'room_exists');
      const room = unwrap(res, 'room update');
      if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
      // The token itself is never written to the audit log.
      await audit(regenerate_qr ? 'room.qr_regenerated' : 'room.updated', currentUser(req).id, { room_id: room.id, changes: Object.keys(fields) });
      return { room: shapeRoom(room) };
    },
  );

  r.post('/rooms/:id/schedules', { onRequest: adminOnly, schema: { params: z.object({ id: uuid }), body: scheduleBody } }, async (req, reply) => {
    const body = req.body;
    const problem = checkScheduleShape(body);
    if (problem) throw new HttpError(400, problem, 'invalid_schedule');
    const room = unwrap(await admin.from('rooms').select('id').eq('id', req.params.id).maybeSingle(), 'room lookup');
    if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
    const person = unwrap(await admin.from('profiles').select('id').eq('id', body.assigned_to).maybeSingle(), 'assignee lookup');
    if (!person) throw new HttpError(400, 'assigned_to is not a known user', 'unknown_assignee');

    const row = unwrap(
      await admin
        .from('cleaning_schedules')
        .insert({ room_id: req.params.id, ...body, days_of_week: body.frequency === 'weekly' ? body.days_of_week : null })
        .select('*')
        .single<ScheduleRow>(),
      'schedule insert',
    );
    await audit('schedule.created', currentUser(req).id, { schedule_id: row.id, room_id: row.room_id, assigned_to: row.assigned_to, frequency: row.frequency, window: `${body.window_start}-${body.window_end}` });
    return reply.code(201).send({ schedule: row });
  });

  r.patch(
    '/schedules/:id',
    {
      onRequest: adminOnly,
      schema: {
        params: z.object({ id: uuid }),
        body: z
          .object({
            assigned_to: uuid.optional(),
            frequency: z.enum(['daily', 'weekdays', 'weekly']).optional(),
            days_of_week: z.array(z.number().int().min(1).max(7)).min(1).max(7).nullable().optional(),
            window_start: timeHHMM.optional(),
            window_end: timeHHMM.optional(),
            is_active: z.boolean().optional(),
          })
          .refine((b) => Object.keys(b).length > 0, 'Nothing to update'),
      },
    },
    async (req) => {
      const current = unwrap(await admin.from('cleaning_schedules').select('*').eq('id', req.params.id).maybeSingle<ScheduleRow>(), 'schedule lookup');
      if (!current) throw new HttpError(404, 'Schedule not found', 'schedule_not_found');
      const merged = { ...current, ...req.body };
      if (merged.frequency !== 'weekly') merged.days_of_week = null;
      const problem = checkScheduleShape(merged);
      if (problem) throw new HttpError(400, problem, 'invalid_schedule');
      if (req.body.assigned_to) {
        const person = unwrap(await admin.from('profiles').select('id').eq('id', req.body.assigned_to).maybeSingle(), 'assignee lookup');
        if (!person) throw new HttpError(400, 'assigned_to is not a known user', 'unknown_assignee');
      }
      const row = unwrap(
        await admin
          .from('cleaning_schedules')
          .update({ ...req.body, days_of_week: merged.days_of_week })
          .eq('id', req.params.id)
          .select('*')
          .single<ScheduleRow>(),
        'schedule update',
      );
      const deactivated = req.body.is_active === false && current.is_active;
      await audit(deactivated ? 'schedule.deactivated' : 'schedule.updated', currentUser(req).id, { schedule_id: row.id, room_id: row.room_id, changes: Object.keys(req.body) });
      return { schedule: row };
    },
  );
}
