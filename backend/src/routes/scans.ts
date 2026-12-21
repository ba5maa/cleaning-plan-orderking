import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { config } from '../config.js';
import { HttpError, errorBody } from '../lib/errors.js';
import { resolvePeriod } from '../lib/period.js';
import { dateOrInstant, pageQuery, scanInput, uuid } from '../lib/schemas.js';
import { admin, unwrap } from '../lib/supabase.js';
import { adminOnly, anyUser, currentUser } from '../plugins/auth.js';
import { submitScan, SCAN_SELECT, toScanViews } from '../services/scans.js';
import { PHOTO_BUCKET, sniffImage } from '../services/storage.js';
import type { ScanRow } from '../types.js';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

type JoinedScan = ScanRow & { rooms: { name: string; floor: number } | null; profiles: { name: string } | null };

async function viewOf(scanId: string) {
  const row = unwrap(await admin.from('scans').select(SCAN_SELECT).eq('id', scanId).single<JoinedScan>(), 'scan reload');
  return (await toScanViews([row]))[0]!;
}

export async function scanRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post('/scans', { onRequest: anyUser, schema: { body: scanInput } }, async (req, reply) => {
    const { scan, duplicate } = await submitScan(currentUser(req).id, req.body);
    return reply.code(duplicate ? 200 : 201).send({ duplicate, scan: await viewOf(scan.id) });
  });

  // Batch sync of the offline queue. Items are validated INDIVIDUALLY so one bad item never
  // fails the batch; each gets its own result. Duplicates return the existing scan.
  r.post('/scans/sync', { onRequest: anyUser, schema: { body: z.object({ scans: z.array(z.unknown()).min(1).max(50) }) } }, async (req) => {
    const user = currentUser(req);
    const results: unknown[] = [];
    for (const raw of req.body.scans) {
      const parsed = scanInput.safeParse(raw);
      const rawId = (raw as { scan_id?: unknown } | null)?.scan_id;
      const scanId = typeof rawId === 'string' ? rawId : null;
      if (!parsed.success) {
        results.push({ scan_id: scanId, status: 'rejected', retryable: false, error: errorBody(400, parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '), 'invalid_scan') });
        continue;
      }
      try {
        const { scan, duplicate } = await submitScan(user.id, parsed.data);
        results.push({ scan_id: scan.id, status: duplicate ? 'duplicate' : 'created', retryable: false, scan: await viewOf(scan.id) });
      } catch (e) {
        if (e instanceof HttpError) {
          results.push({ scan_id: parsed.data.scan_id, status: 'rejected', retryable: false, error: errorBody(e.statusCode, e.message, e.code) });
        } else {
          req.log.error(e);
          // unexpected failure: the client should keep the item and retry later
          results.push({ scan_id: parsed.data.scan_id, status: 'failed', retryable: true, error: errorBody(500, 'Temporary server error', 'server_error') });
        }
      }
    }
    return { results };
  });

  r.post('/scans/:id/photo', { onRequest: anyUser, schema: { params: z.object({ id: uuid }) } }, async (req, reply) => {
    const user = currentUser(req);
    const scan = unwrap(await admin.from('scans').select('id,user_id,photo_path').eq('id', req.params.id).maybeSingle<Pick<ScanRow, 'id' | 'user_id' | 'photo_path'>>(), 'scan lookup');
    if (!scan || scan.user_id !== user.id) throw new HttpError(404, 'Scan not found', 'scan_not_found');
    if (scan.photo_path) return reply.send({ attached: false, already_attached: true, scan: await viewOf(scan.id) });

    if (!req.isMultipart()) throw new HttpError(415, 'Send the photo as multipart/form-data', 'not_multipart');
    const part = await req.file({ limits: { fileSize: MAX_PHOTO_BYTES, files: 1 } });
    if (!part) throw new HttpError(400, 'No file uploaded (field name: photo)', 'no_file');
    const bytes = await part.toBuffer();
    if (part.file.truncated) throw new HttpError(413, 'Photo is larger than 5 MB', 'photo_too_large');
    const kind = sniffImage(bytes);
    if (!kind) throw new HttpError(415, 'Only JPEG, PNG or WebP images are accepted', 'unsupported_image');

    const path = `${user.id}/${scan.id}.${kind.ext}`;
    const { error } = await admin.storage.from(PHOTO_BUCKET).upload(path, bytes, { contentType: kind.mime, upsert: true });
    if (error) throw new HttpError(502, 'Could not store the photo', 'storage_error');

    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const attached = unwrap(await admin.rpc('attach_scan_photo', { p_scan_id: scan.id, p_actor_id: user.id, p_path: path, p_sha256: sha256, p_bytes: bytes.length }), 'attach_scan_photo') as boolean;
    return reply.code(attached ? 201 : 200).send({ attached, already_attached: !attached, scan: await viewOf(scan.id) });
  });

  r.get('/scans/my', { onRequest: anyUser, schema: { querystring: pageQuery.extend({ room_id: uuid.optional() }) } }, async (req) => {
    const { page, page_size, room_id } = req.query;
    const from = (page - 1) * page_size;
    let mine = admin.from('scans').select(SCAN_SELECT, { count: 'exact' }).eq('user_id', currentUser(req).id);
    if (room_id) mine = mine.eq('room_id', room_id);
    const res = await mine
      .order('scanned_at', { ascending: false })
      .order('id')
      .range(from, from + page_size - 1)
      .overrideTypes<JoinedScan[], { merge: false }>();
    const rows = unwrap(res, 'my scans');
    const total = res.count ?? rows.length;
    return { items: await toScanViews(rows), page, page_size, total, has_more: from + rows.length < total };
  });

  // One scan: the owner sees their own; an admin sees any, plus its audit trail and the chain status.
  r.get('/scans/:id', { onRequest: anyUser, schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const user = currentUser(req);
    const res = await admin.from('scans').select(SCAN_SELECT).eq('id', req.params.id).maybeSingle<JoinedScan>();
    const row = unwrap(res, 'scan lookup');
    // 404 (not 403) for someone else's scan: do not reveal that the id exists
    if (!row || (user.role !== 'admin' && row.user_id !== user.id)) throw new HttpError(404, 'Scan not found', 'scan_not_found');
    const scan = (await toScanViews([row]))[0]!;
    if (user.role !== 'admin') return { scan };
    type AuditRow = { id: number; action: string; actor_id: string | null; created_at: string; prev_hash: string; hash: string; details: unknown };
    const entries = unwrap(await admin.from('audit_log').select('id,action,actor_id,created_at,prev_hash,hash,details').eq('scan_id', row.id).order('id').overrideTypes<AuditRow[], { merge: false }>(), 'scan audit');
    const chain = unwrap(await admin.rpc('verify_audit_chain'), 'verify_audit_chain') as { valid: boolean; checked: number; broken_at_id?: number };
    const brokenAt = chain.valid ? null : (chain.broken_at_id ?? null);
    return {
      scan,
      audit: entries.map((e) => ({ ...e, intact: brokenAt === null || e.id < brokenAt })),
      chain: { valid: chain.valid, checked: chain.checked, broken_at_id: brokenAt },
    };
  });

  r.get(
    '/scans',
    {
      onRequest: adminOnly,
      schema: { querystring: pageQuery.extend({ room_id: uuid.optional(), staff_id: uuid.optional(), from: dateOrInstant.optional(), to: dateOrInstant.optional() }) },
    },
    async (req) => {
      const { page, page_size, room_id, staff_id, from: f, to: t } = req.query;
      const { fromIso, toIso } = resolvePeriod(f, t, config.APP_TIMEZONE);
      let q = admin.from('scans').select(SCAN_SELECT, { count: 'exact' });
      if (room_id) q = q.eq('room_id', room_id);
      if (staff_id) q = q.eq('user_id', staff_id);
      if (fromIso) q = q.gte('scanned_at', fromIso);
      if (toIso) q = q.lt('scanned_at', toIso);
      const offset = (page - 1) * page_size;
      const res = await q.order('scanned_at', { ascending: false }).order('id').range(offset, offset + page_size - 1).overrideTypes<JoinedScan[], { merge: false }>();
      const rows = unwrap(res, 'scans list');
      const total = res.count ?? rows.length;
      return { items: await toScanViews(rows), page, page_size, total, has_more: offset + rows.length < total };
    },
  );
}
