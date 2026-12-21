import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { config } from '../config.js';
import { audit } from '../lib/audit.js';
import { HttpError } from '../lib/errors.js';
import { pageQuery, uuid } from '../lib/schemas.js';
import { admin, fetchAll, unwrap } from '../lib/supabase.js';
import { addDays, compareLocalDates, formatLocalDate, parseLocalDate, startOfLocalDayMs } from '../lib/tz.js';
import { adminOnly, currentUser } from '../plugins/auth.js';
import { buildCsv, buildPdf, type ProofData, type ProofScan } from '../services/exports.js';
import { loadOccurrences, loadTodayFor, toOccurrenceDto, todayLocal } from '../services/occurrences.js';
import { EXPORT_BUCKET } from '../services/storage.js';
import type { ChecklistItem, ProfileRow, RoomRow } from '../types.js';

const MAX_SPAN_DAYS = 62;

const range = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() });

function resolveRange(from?: string, to?: string) {
  const today = todayLocal();
  const toDate = to ? parseLocalDate(to) : today;
  const fromDate = from ? parseLocalDate(from) : addDays(toDate, -6);
  if (compareLocalDates(fromDate, toDate) > 0) throw new HttpError(400, '`from` must not be after `to`', 'invalid_period');
  if (compareLocalDates(toDate, addDays(fromDate, MAX_SPAN_DAYS)) > 0) throw new HttpError(400, `Period is limited to ${MAX_SPAN_DAYS} days`, 'period_too_long');
  return { fromDate, toDate };
}

export async function reportRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get('/reports/overdue', { onRequest: adminOnly, schema: { querystring: range.extend({ room_id: uuid.optional(), staff_id: uuid.optional() }) } }, async (req) => {
    const { fromDate, toDate } = resolveRange(req.query.from, req.query.to);
    const occ = await loadOccurrences(fromDate, toDate, { roomId: req.query.room_id, staffId: req.query.staff_id });
    const items = occ.filter((o) => o.status === 'overdue').map(toOccurrenceDto).reverse();
    return { from: formatLocalDate(fromDate), to: formatLocalDate(toDate), timezone: config.APP_TIMEZONE, count: items.length, items };
  });

  r.get(
    '/reports/proof',
    {
      onRequest: adminOnly,
      schema: { querystring: range.extend({ room_id: uuid.optional(), format: z.enum(['pdf', 'csv']) }) },
    },
    async (req) => {
      const admin_ = currentUser(req);
      const { room_id, format } = req.query;
      const { fromDate, toDate } = resolveRange(req.query.from, req.query.to);
      const tz = config.APP_TIMEZONE;
      const fromIso = new Date(startOfLocalDayMs(fromDate, tz)).toISOString();
      const toIso = new Date(startOfLocalDayMs(addDays(toDate, 1), tz)).toISOString();

      let roomLabel = 'All rooms';
      if (room_id) {
        const room = unwrap(await admin.from('rooms').select('name,floor').eq('id', room_id).maybeSingle<Pick<RoomRow, 'name' | 'floor'>>(), 'room lookup');
        if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
        roomLabel = `${room.name} (floor ${room.floor})`;
      }

      type Joined = {
        id: string; scanned_at: string; synced_at: string; checklist: ChecklistItem[]; photo_path: string | null;
        rooms: { name: string; floor: number } | null; profiles: { name: string } | null;
      };
      const rows = await fetchAll<Joined>((from, to) => {
        let q = admin.from('scans').select('id,scanned_at,synced_at,checklist,photo_path, rooms(name,floor), profiles:user_id(name)').gte('scanned_at', fromIso).lt('scanned_at', toIso);
        if (room_id) q = q.eq('room_id', room_id);
        return q.order('scanned_at').range(from, to).overrideTypes<Joined[], { merge: false }>();
      }, 'proof scans');

      const scans: ProofScan[] = rows.map((s) => ({
        id: s.id, scanned_at: s.scanned_at, synced_at: s.synced_at,
        room_name: s.rooms?.name ?? '?', floor: s.rooms?.floor ?? 0, staff_name: s.profiles?.name ?? '?',
        checklist: s.checklist, has_photo: !!s.photo_path,
      }));
      const overdue = (await loadOccurrences(fromDate, toDate, { roomId: room_id })).filter((o) => o.status === 'overdue').map(toOccurrenceDto);
      const chain = unwrap(await admin.rpc('verify_audit_chain'), 'verify_audit_chain') as ProofData['chain'];

      const generatedAt = new Date().toISOString();
      const data: ProofData = {
        title: 'Cleaning proof report', roomLabel,
        periodLabel: `${formatLocalDate(fromDate)} to ${formatLocalDate(toDate)}`,
        generatedAt, timezone: tz, scans, overdue, chain,
      };
      const body = format === 'pdf' ? await buildPdf(data) : Buffer.from(buildCsv(data), 'utf8');
      const slug = (room_id ? roomLabel : 'all-rooms').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
      const filename = `proof-${slug}-${formatLocalDate(fromDate)}-${formatLocalDate(toDate)}.${format}`;
      const key = `${admin_.id}/${Date.now()}-${filename}`;

      const up = await admin.storage.from(EXPORT_BUCKET).upload(key, body, { contentType: format === 'pdf' ? 'application/pdf' : 'text/csv', upsert: false });
      if (up.error) throw new HttpError(502, 'Could not store the export', 'storage_error');
      const signed = await admin.storage.from(EXPORT_BUCKET).createSignedUrl(key, config.EXPORT_URL_TTL_SECONDS, { download: filename });
      if (signed.error || !signed.data) throw new HttpError(502, 'Could not sign the export URL', 'storage_error');

      await audit('export.generated', admin_.id, { format, room_id: room_id ?? null, from: formatLocalDate(fromDate), to: formatLocalDate(toDate), scans: scans.length, missed: overdue.length });
      return { url: signed.data.signedUrl, filename, format, expires_in: config.EXPORT_URL_TTL_SECONDS, scans: scans.length, missed: overdue.length, chain_valid: chain.valid };
    },
  );

  r.get('/dashboard/summary', { onRequest: adminOnly }, async () => {
    const tz = config.APP_TIMEZONE;
    const now = Date.now();
    const today = todayLocal(now);
    const startIso = new Date(startOfLocalDayMs(today, tz)).toISOString();
    const endIso = new Date(startOfLocalDayMs(addDays(today, 1), tz)).toISOString();

    const occ = await loadTodayFor(null, now);
    const todays = occ.map(toOccurrenceDto);

    type Joined = { id: string; scanned_at: string; room_id: string; user_id: string; rooms: { name: string; floor: number } | null; profiles: { name: string } | null };
    const scanRes = await admin
      .from('scans')
      .select('id,scanned_at,room_id,user_id, rooms(name,floor), profiles:user_id(name)', { count: 'exact' })
      .gte('scanned_at', startIso).lt('scanned_at', endIso)
      .order('scanned_at', { ascending: false }).limit(200)
      .overrideTypes<Joined[], { merge: false }>();
    const scans = unwrap(scanRes, 'today scans');

    const byStaff = new Map<string, { id: string; name: string | null; assigned: number; done: number; overdue: number; due: number }>();
    for (const o of todays) {
      const s = byStaff.get(o.staff_id) ?? { id: o.staff_id, name: o.staff_name, assigned: 0, done: 0, overdue: 0, due: 0 };
      s.assigned++;
      s[o.status]++;
      byStaff.set(o.staff_id, s);
    }
    const overdue = todays.filter((o) => o.status === 'overdue');
    const staffOnDuty = [...byStaff.values()].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));

    return {
      date: formatLocalDate(today),
      timezone: tz,
      cleaningsToday: {
        count: scanRes.count ?? scans.length,
        items: scans.map((s) => ({ id: s.id, scanned_at: s.scanned_at, room_id: s.room_id, room_name: s.rooms?.name ?? '?', floor: s.rooms?.floor ?? null, staff_id: s.user_id, staff_name: s.profiles?.name ?? '?' })),
      },
      overdue: { count: overdue.length, items: overdue },
      staffOnDuty: { count: staffOnDuty.length, items: staffOnDuty },
      occurrences: { total: todays.length, done: todays.filter((o) => o.status === 'done').length },
    };
  });

  r.get('/staff', { onRequest: adminOnly }, async () => {
    const rows = unwrap(await admin.from('profiles').select('id,name,email,role').eq('role', 'staff').order('name').overrideTypes<Pick<ProfileRow, 'id' | 'name' | 'email' | 'role'>[], { merge: false }>(), 'staff list');
    return { items: rows };
  });

  r.get('/audit/verify', { onRequest: adminOnly }, async () => {
    const result = unwrap(await admin.rpc('verify_audit_chain'), 'verify_audit_chain') as Record<string, unknown>;
    return { ...result, verified_at: new Date().toISOString() };
  });

  r.get('/audit', { onRequest: adminOnly, schema: { querystring: pageQuery } }, async (req) => {
    const { page, page_size } = req.query;
    const from = (page - 1) * page_size;
    type Row = { id: number; scan_id: string | null; actor_id: string | null; action: string; details: unknown; created_at: string; prev_hash: string; hash: string };
    const res = await admin.from('audit_log').select('*', { count: 'exact' }).order('id', { ascending: false }).range(from, from + page_size - 1).overrideTypes<Row[], { merge: false }>();
    const rows = unwrap(res, 'audit list');
    const actorIds = [...new Set(rows.map((x) => x.actor_id).filter((x): x is string => !!x))];
    const names = new Map<string, string>();
    if (actorIds.length) {
      const ps = unwrap(await admin.from('profiles').select('id,name').in('id', actorIds).overrideTypes<{ id: string; name: string }[], { merge: false }>(), 'actors');
      for (const p of ps) names.set(p.id, p.name);
    }
    const total = res.count ?? rows.length;
    return { items: rows.map((x) => ({ ...x, actor_name: x.actor_id ? (names.get(x.actor_id) ?? null) : null })), page, page_size, total, has_more: from + rows.length < total };
  });
}
