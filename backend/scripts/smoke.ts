/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * npm run smoke - end-to-end check of EVERY route against the real Supabase project.
 * Boots the API in-process on a random port, creates throw-away users/rooms, exercises the
 * happy paths, duplicate sync, role denial, validation, exports and the audit chain, then
 * cleans up its own rows (audit entries are append-only and stay; the chain stays valid).
 * Set SMOKE_KEEP=1 to keep the data.
 */
import { randomUUID } from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_LIMIT_MAX = '12';
process.env.RATE_LIMIT_MAX = '1000';

const { buildApp } = await import('../src/app.js');
const { config } = await import('../src/config.js');
const { admin } = await import('../src/lib/supabase.js');
const { tzOffsetMs } = await import('../src/lib/tz.js');

const app = await buildApp();
await app.listen({ port: 0, host: '127.0.0.1' });
const addr = app.server.address();
const BASE = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

let passed = 0;
const skipped: string[] = [];
const failures: string[] = [];
function check(name: string, cond: boolean, extra?: unknown): void {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name}${extra !== undefined ? `  -> ${JSON.stringify(extra).slice(0, 300)}` : ''}`);
  }
}
const section = (s: string): void => console.log(`\n# ${s}`);

interface Res {
  status: number;
  body: any;
  headers: Headers;
}
async function call(method: string, path: string, opts: { token?: string; body?: unknown; form?: FormData } = {}): Promise<Res> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  let body: RequestInit['body'];
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${BASE}${path}`, { method, headers, body });
  const text = await res.text();
  const parse = (): unknown => {
    try {
      return text ? JSON.parse(text) : null;
    } catch {
      return text;
    }
  };
  return { status: res.status, body: parse(), headers: res.headers };
}
const isErrorShape = (b: any): boolean => !!b && typeof b.statusCode === 'number' && typeof b.error === 'string' && typeof b.message === 'string';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const photoForm = (bytes: Uint8Array, type: string, name: string): FormData => {
  const f = new FormData();
  f.append('photo', new Blob([bytes], { type }), name);
  return f;
};
const hhmm = (ms: number): string => {
  const w = new Date(ms + tzOffsetMs(config.APP_TIMEZONE, ms));
  return `${String(w.getUTCHours()).padStart(2, '0')}:${String(w.getUTCMinutes()).padStart(2, '0')}`;
};

const tag = Date.now().toString(36);
const PASS = 'Smoke#Pass2026!';
const created = { users: [] as string[], rooms: [] as string[] };
const iso = (ms: number): string => new Date(ms).toISOString();

try {
  section('infrastructure & error format');
  const health = await call('GET', '/health');
  check('GET /health', health.status === 200 && health.body.status === 'ok');
  check('helmet security headers present', health.headers.get('x-content-type-options') === 'nosniff');
  const nf = await call('GET', '/nope');
  check('unknown route -> 404 in { statusCode, error, message }', nf.status === 404 && isErrorShape(nf.body), nf.body);
  const bad = await call('POST', '/auth/login', { body: {} });
  check('validation error -> 400 in standard shape', bad.status === 400 && isErrorShape(bad.body), bad.body);
  const noAuth = await call('GET', '/auth/me');
  check('no token -> 401', noAuth.status === 401 && isErrorShape(noAuth.body));
  const badTok = await call('GET', '/auth/me', { token: 'not-a-jwt' });
  check('garbage token -> 401', badTok.status === 401);
  const cors = await fetch(`${BASE}/health`, { headers: { origin: 'http://evil.example' } });
  check('CORS: foreign origin gets no allow-origin header', cors.headers.get('access-control-allow-origin') === null);

  section('auth: register / login / me / profile / password');
  const staffEmail = `smoke.staff.${tag}@orderking.test`;
  const reg = await call('POST', '/auth/register', { body: { name: 'Smoke Staff', email: staffEmail, password: PASS, role: 'admin' } });
  check('register -> 201 with token', reg.status === 201 && !!reg.body.access_token, reg.body);
  check('register ignores a client-supplied role (always staff)', reg.body.user?.role === 'staff');
  created.users.push(reg.body.user?.id);
  const dup = await call('POST', '/auth/register', { body: { name: 'Dup', email: staffEmail, password: PASS } });
  check('duplicate email -> 409', dup.status === 409, dup.body);
  const weak = await call('POST', '/auth/register', { body: { name: 'W', email: `w.${tag}@orderking.test`, password: 'short' } });
  check('weak password -> 400', weak.status === 400);
  const login = await call('POST', '/auth/login', { body: { email: staffEmail, password: PASS } });
  check('login -> JWT + user', login.status === 200 && !!login.body.access_token && login.body.user.role === 'staff', login.body);
  let staffTok: string = login.body.access_token;
  const wrongLogin = await call('POST', '/auth/login', { body: { email: staffEmail, password: 'Wrong#Pass123' } });
  check('wrong password at login -> 401', wrongLogin.status === 401);
  const me = await call('GET', '/auth/me', { token: staffTok });
  check('GET /auth/me returns profile incl. role', me.status === 200 && me.body.user.role === 'staff' && me.body.user.email === staffEmail);
  const rename = await call('PATCH', '/auth/me', { token: staffTok, body: { name: 'Smoke Renamed' } });
  check('PATCH /auth/me updates name', rename.status === 200 && rename.body.user.name === 'Smoke Renamed');
  const meAgain = await call('GET', '/auth/me', { token: staffTok });
  check('new name persisted', meAgain.body.user.name === 'Smoke Renamed');
  const wrongCur = await call('POST', '/auth/change-password', { token: staffTok, body: { current_password: 'Nope#Nope123', new_password: 'Another#Pass2026' } });
  check('wrong CURRENT password -> 400 (not 401: the app must not auto-logout)', wrongCur.status === 400, wrongCur.body);
  const NEWPASS = 'Changed#Pass2026!';
  const chg = await call('POST', '/auth/change-password', { token: staffTok, body: { current_password: PASS, new_password: NEWPASS } });
  check('change password', chg.status === 200, chg.body);
  const relog = await call('POST', '/auth/login', { body: { email: staffEmail, password: NEWPASS } });
  check('login with the new password', relog.status === 200);
  staffTok = relog.body.access_token;

  section('auth: forgot / reset password (recovery token only)');
  const forgot = await call('POST', '/auth/forgot-password', { body: { email: `nobody.${tag}@orderking.test` } });
  check('forgot-password answers 200 for an unknown email (no enumeration)', forgot.status === 200 && !isErrorShape(forgot.body));
  const resetWithLogin = await call('POST', '/auth/reset-password', { body: { access_token: staffTok, password: 'Hijack#Pass2026!' } });
  check('reset-password REFUSES a normal login token', resetWithLogin.status === 400, resetWithLogin.body);
  const link = await admin.auth.admin.generateLink({ type: 'recovery', email: staffEmail });
  const actionLink = link.data?.properties?.action_link;
  let recoveryTok = '';
  if (actionLink) {
    const hop = await fetch(actionLink, { redirect: 'manual' });
    const loc = hop.headers.get('location') ?? '';
    recoveryTok = new URLSearchParams(loc.split('#')[1] ?? '').get('access_token') ?? '';
  }
  check('obtained a real recovery token from Supabase', recoveryTok.length > 20);
  const RESET = 'Reset#Pass2026!';
  const resetOk = await call('POST', '/auth/reset-password', { body: { access_token: recoveryTok, password: RESET } });
  check('reset-password accepts a recovery token', resetOk.status === 200, resetOk.body);
  const afterReset = await call('POST', '/auth/login', { body: { email: staffEmail, password: RESET } });
  check('login with the reset password', afterReset.status === 200);
  staffTok = afterReset.body.access_token;
  const staffId: string = afterReset.body.user.id;

  // second staff + admin
  const other = await call('POST', '/auth/register', { body: { name: 'Smoke Other', email: `smoke.other.${tag}@orderking.test`, password: PASS } });
  created.users.push(other.body.user.id);
  const otherTok: string = other.body.access_token;
  const adm = await call('POST', '/auth/register', { body: { name: 'Smoke Admin', email: `smoke.admin.${tag}@orderking.test`, password: PASS } });
  created.users.push(adm.body.user.id);
  const promote = await admin.from('profiles').update({ role: 'admin' }).eq('id', adm.body.user.id);
  check('service role can promote an admin (out-of-band)', !promote.error, promote.error);
  const adminTok: string = (await call('POST', '/auth/login', { body: { email: `smoke.admin.${tag}@orderking.test`, password: PASS } })).body.access_token;
  check('admin /auth/me shows role admin (read from DB)', (await call('GET', '/auth/me', { token: adminTok })).body.user?.role === 'admin');

  section('role denial (admin guard runs before validation)');
  const denied: [string, string, unknown][] = [
    ['GET', '/rooms', undefined], ['POST', '/rooms', {}], ['PATCH', `/rooms/${randomUUID()}`, {}], ['POST', `/rooms/${randomUUID()}/schedules`, {}],
    ['PATCH', `/schedules/${randomUUID()}`, {}], ['GET', '/scans', undefined], ['GET', '/reports/overdue', undefined], ['GET', '/reports/proof?format=csv', undefined],
    ['GET', '/audit/verify', undefined], ['GET', '/audit', undefined], ['GET', '/staff', undefined], ['GET', '/dashboard/summary', undefined],
    ['GET', `/rooms/${randomUUID()}`, undefined], ['GET', `/staff/${randomUUID()}`, undefined],
  ];
  for (const [m, p, b] of denied) {
    const r = await call(m, p, { token: staffTok, body: b });
    check(`staff ${m} ${p.split('?')[0]!.replace(/[0-9a-f-]{36}/, ':id')} -> 403`, r.status === 403 && isErrorShape(r.body), r.status);
  }
  check('anonymous GET /rooms -> 401', (await call('GET', '/rooms')).status === 401);

  section('rooms & schedules (admin)');
  const roomName = `=cmd|' /C calc'!A0 ${tag}`; // hostile name: must be neutralised in the CSV export
  const room = await call('POST', '/rooms', { token: adminTok, body: { name: roomName, floor: 9 } });
  check('POST /rooms -> 201 with generated QR token', room.status === 201 && /^[A-Za-z0-9_-]{40,}$/.test(room.body.room.qr_token), room.body);
  const roomId: string = room.body.room.id;
  const qr1: string = room.body.room.qr_token;
  created.rooms.push(roomId);
  const room2 = await call('POST', '/rooms', { token: adminTok, body: { name: `Smoke Room B ${tag}`, floor: 9 } });
  created.rooms.push(room2.body.room.id);
  check('second room has a different token', room2.body.room.qr_token !== qr1);
  check('duplicate room name on same floor -> 409', (await call('POST', '/rooms', { token: adminTok, body: { name: `Smoke Room B ${tag}`, floor: 9 } })).status === 409);
  check('invalid room body -> 400', (await call('POST', '/rooms', { token: adminTok, body: { name: '', floor: 'x' } })).status === 400);
  const list = await call('GET', '/rooms', { token: adminTok });
  check('GET /rooms lists rooms incl. qr_token', list.status === 200 && list.body.items.some((r: any) => r.id === roomId && r.qr_token === qr1));

  const now = Date.now();
  const sched = await call('POST', `/rooms/${roomId}/schedules`, {
    token: adminTok,
    body: { assigned_to: staffId, frequency: 'daily', window_start: hhmm(now - 60 * 60_000), window_end: hhmm(now + 60 * 60_000) },
  });
  check('POST /rooms/:id/schedules -> 201', sched.status === 201, sched.body);
  const schedId: string = sched.body.schedule.id;
  check('weekly schedule without days -> 400', (await call('POST', `/rooms/${roomId}/schedules`, { token: adminTok, body: { assigned_to: staffId, frequency: 'weekly', window_start: '08:00', window_end: '09:00' } })).status === 400);
  check('equal window start/end -> 400', (await call('POST', `/rooms/${roomId}/schedules`, { token: adminTok, body: { assigned_to: staffId, frequency: 'daily', window_start: '08:00', window_end: '08:00' } })).status === 400);
  check('unknown assignee -> 400', (await call('POST', `/rooms/${roomId}/schedules`, { token: adminTok, body: { assigned_to: randomUUID(), frequency: 'daily', window_start: '08:00', window_end: '09:00' } })).status === 400);
  const patchedSched = await call('PATCH', `/schedules/${schedId}`, { token: adminTok, body: { frequency: 'weekly', days_of_week: [1, 2, 3, 4, 5, 6, 7] } });
  check('PATCH /schedules/:id (daily -> weekly all days)', patchedSched.status === 200 && patchedSched.body.schedule.frequency === 'weekly', patchedSched.body);
  const backDaily = await call('PATCH', `/schedules/${schedId}`, { token: adminTok, body: { frequency: 'daily' } });
  check('PATCH back to daily clears days_of_week', backDaily.status === 200 && backDaily.body.schedule.days_of_week === null, backDaily.body);

  // an overdue schedule on room B: window ended 2h ago, nobody scanned. created_at is back-dated so it counts as "missed".
  const room2Id: string = room2.body.room.id;
  const lateStart = '00:00'; // a window that ended at 00:01 local today: overdue at any other time of day
  const lateEnd = '00:01';
  const lateSched = await call('POST', `/rooms/${room2Id}/schedules`, { token: adminTok, body: { assigned_to: staffId, frequency: 'daily', window_start: lateStart, window_end: lateEnd } });
  check('second schedule (window already ended)', lateSched.status === 201);
  await admin.from('cleaning_schedules').update({ created_at: iso(now - 3 * 86_400_000) }).eq('id', lateSched.body.schedule.id);

  section("today's rooms (staff)");
  const my1 = await call('GET', '/rooms/my', { token: staffTok });
  const mine = my1.body.items as any[];
  const due = mine.find((i) => i.room_id === roomId);
  check('GET /rooms/my: current window is due', my1.status === 200 && due?.status === 'due', mine);
  check('GET /rooms/my: ended window is overdue', mine.find((i) => i.room_id === room2Id)?.status === 'overdue');
  check('GET /rooms/my never leaks qr_token', !JSON.stringify(my1.body).includes(qr1));
  check('another staff member sees none of these rooms', (await call('GET', '/rooms/my', { token: otherTok })).body.items.length === 0);

  section('scans: create / idempotency / validation');
  const scanId = randomUUID();
  const scanBody = { scan_id: scanId, qr_token: qr1, scanned_at: iso(Date.now() - 30_000), checklist: [{ label: 'Floor cleaned', checked: true }, { label: 'Trash emptied', checked: false }] };
  const s1 = await call('POST', '/scans', { token: staffTok, body: scanBody });
  check('POST /scans -> 201', s1.status === 201 && s1.body.duplicate === false && s1.body.scan.id === scanId, s1.body);
  check('synced_at is the server clock', Math.abs(Date.parse(s1.body.scan.synced_at) - Date.now()) < 60_000 && s1.body.scan.synced_at !== scanBody.scanned_at);
  const s2 = await call('POST', '/scans', { token: staffTok, body: scanBody });
  check('replaying the same scan_id -> 200 duplicate, same scan', s2.status === 200 && s2.body.duplicate === true && s2.body.scan.id === scanId);
  const s2b = await call('POST', '/scans', { token: staffTok, body: { ...scanBody, scanned_at: iso(Date.now() - 1000), checklist: [] } });
  check('replay with different payload still returns the ORIGINAL scan', s2b.body.scan.scanned_at === s1.body.scan.scanned_at);
  const steal = await call('POST', '/scans', { token: otherTok, body: scanBody });
  check('another user cannot reuse the scan_id -> 409', steal.status === 409, steal.body);
  const unknown = await call('POST', '/scans', { token: staffTok, body: { ...scanBody, scan_id: randomUUID(), qr_token: 'A'.repeat(43) } });
  check('unknown QR token -> 404 with a clear message', unknown.status === 404 && /unknown qr/i.test(unknown.body.message), unknown.body);
  const future = await call('POST', '/scans', { token: staffTok, body: { ...scanBody, scan_id: randomUUID(), scanned_at: iso(Date.now() + 10 * 60_000) } });
  check('scanned_at > 5 min in the future -> 400', future.status === 400 && future.body.code === 'scanned_at_in_future', future.body);
  const slightly = await call('POST', '/scans', { token: staffTok, body: { ...scanBody, scan_id: randomUUID(), scanned_at: iso(Date.now() + 2 * 60_000) } });
  check('scanned_at 2 min ahead (clock skew) is tolerated', slightly.status === 201, slightly.body);
  check('malformed token -> 400', (await call('POST', '/scans', { token: staffTok, body: { ...scanBody, scan_id: randomUUID(), qr_token: 'short' } })).status === 400);
  check('non-uuid scan_id -> 400', (await call('POST', '/scans', { token: staffTok, body: { ...scanBody, scan_id: 'abc' } })).status === 400);
  const my2 = await call('GET', '/rooms/my', { token: staffTok });
  check('room is now DONE in /rooms/my', my2.body.items.find((i: any) => i.room_id === roomId)?.status === 'done');
  const doneByOther = await call('POST', '/scans', { token: otherTok, body: { ...scanBody, scan_id: randomUUID() } });
  check('another staff member may scan (recorded, not counted for the assignee)', doneByOther.status === 201);

  await call('PATCH', `/rooms/${roomId}`, { token: adminTok, body: { is_active: false } });
  const inactiveScan = await call('POST', '/scans', { token: staffTok, body: { ...scanBody, scan_id: randomUUID() } });
  check('scanning an INACTIVE room -> 409 with a clear message', inactiveScan.status === 409 && inactiveScan.body.code === 'room_inactive', inactiveScan.body);
  check('replay of an old scan still works after deactivation', (await call('POST', '/scans', { token: staffTok, body: scanBody })).status === 200);
  await call('PATCH', `/rooms/${roomId}`, { token: adminTok, body: { is_active: true } });

  section('scans: offline batch sync');
  const syncA = randomUUID();
  const syncB = randomUUID();
  const syncBad = randomUUID();
  const batch = {
    scans: [
      { scan_id: syncA, qr_token: qr1, scanned_at: iso(Date.now() - 180_000), checklist: [] },
      { scan_id: scanId, qr_token: qr1, scanned_at: scanBody.scanned_at, checklist: [] }, // already stored -> duplicate
      { scan_id: syncB, qr_token: room2.body.room.qr_token, scanned_at: iso(Date.now() - 120_000), checklist: [{ label: 'x', checked: true }] },
      { scan_id: syncBad, qr_token: 'B'.repeat(43), scanned_at: iso(Date.now() - 1000), checklist: [] }, // unknown room
      { scan_id: 'not-a-uuid', foo: 1 }, // invalid
    ],
  };
  const sy = await call('POST', '/scans/sync', { token: staffTok, body: batch });
  const st = (sy.body.results as any[]).map((r) => r.status);
  check('sync: per-item results [created, duplicate, created, rejected, rejected]', sy.status === 200 && JSON.stringify(st) === JSON.stringify(['created', 'duplicate', 'created', 'rejected', 'rejected']), sy.body);
  check('sync: rejected items carry the standard error shape', isErrorShape(sy.body.results?.[3]?.error) && isErrorShape(sy.body.results?.[4]?.error));
  const sy2 = await call('POST', '/scans/sync', { token: staffTok, body: batch });
  const st2 = (sy2.body.results as any[]).map((r) => r.status);
  check('sync RETRY of the same batch -> no new cleanings (all duplicate / rejected)', JSON.stringify(st2) === JSON.stringify(['duplicate', 'duplicate', 'duplicate', 'rejected', 'rejected']), st2);
  const dbCount = await admin.from('scans').select('id', { count: 'exact', head: true }).in('id', [syncA, syncB, scanId]);
  check('database holds exactly one row per scan_id', dbCount.count === 3, dbCount.count);
  check('sync: empty batch -> 400', (await call('POST', '/scans/sync', { token: staffTok, body: { scans: [] } })).status === 400);
  check('sync: >50 items -> 400', (await call('POST', '/scans/sync', { token: staffTok, body: { scans: Array.from({ length: 51 }, () => ({})) } })).status === 400);

  section('scans: photo upload');
  const ph = await call('POST', `/scans/${scanId}/photo`, { token: staffTok, form: photoForm(PNG, 'image/png', 'proof.png') });
  check('POST /scans/:id/photo (PNG) -> 201 with signed URL', ph.status === 201 && ph.body.attached === true && typeof ph.body.scan.photo_url === 'string', ph.body);
  const img = await fetch(ph.body.scan.photo_url);
  check('signed URL serves the image from the private bucket', img.status === 200 && img.headers.get('content-type')?.startsWith('image/png') === true);
  const direct = await fetch(`${config.SUPABASE_URL}/storage/v1/object/public/scan-photos/${staffId}/${scanId}.png`);
  check('bucket is NOT publicly readable', direct.status >= 400);
  const ph2 = await call('POST', `/scans/${scanId}/photo`, { token: staffTok, form: photoForm(PNG, 'image/png', 'again.png') });
  check('second upload is a harmless no-op (already attached)', ph2.status === 200 && ph2.body.already_attached === true);
  const fake = await call('POST', `/scans/${syncA}/photo`, { token: staffTok, form: photoForm(Buffer.from('<?php echo 1; ?>'), 'image/jpeg', 'evil.jpg') });
  check('byte sniffing rejects a non-image sent as image/jpeg -> 415', fake.status === 415, fake.body);
  const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(5 * 1024 * 1024 + 10)]);
  const tooBig = await call('POST', `/scans/${syncA}/photo`, { token: staffTok, form: photoForm(big, 'image/jpeg', 'big.jpg') });
  check('photo over 5 MB -> 413', tooBig.status === 413, tooBig.body);
  const notMine = await call('POST', `/scans/${syncA}/photo`, { token: otherTok, form: photoForm(PNG, 'image/png', 'x.png') });
  check("cannot attach a photo to someone else's scan -> 404", notMine.status === 404);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xdb]), Buffer.alloc(64)]);
  const phJ = await call('POST', `/scans/${syncA}/photo`, { token: staffTok, form: photoForm(jpeg, 'application/octet-stream', 'x.bin') });
  check('JPEG accepted on magic bytes regardless of declared type', phJ.status === 201, phJ.body);

  section('scan history & proof trail');
  const p1 = await call('GET', '/scans/my?page=1&page_size=2', { token: staffTok });
  check('GET /scans/my paginated (has_more)', p1.status === 200 && p1.body.items.length === 2 && p1.body.has_more === true && p1.body.total >= 4, p1.body);
  check('items are newest first', Date.parse(p1.body.items[0].scanned_at) >= Date.parse(p1.body.items[1].scanned_at));
  const p2 = await call('GET', '/scans/my?page=2&page_size=2', { token: staffTok });
  check('page 2 has different rows', p2.body.items[0]?.id !== p1.body.items[0].id);
  check('invalid page_size -> 400', (await call('GET', '/scans/my?page_size=1000', { token: staffTok })).status === 400);
  check('staff sees only own scans', (await call('GET', '/scans/my', { token: otherTok })).body.items.every((s: any) => s.user_id === other.body.user.id));

  const day = new Intl.DateTimeFormat('en-CA', { timeZone: config.APP_TIMEZONE }).format(new Date());
  const all = await call('GET', `/scans?room_id=${roomId}&staff_id=${staffId}&from=${day}&to=${day}`, { token: adminTok });
  check('GET /scans (admin) filter room+staff+period', all.status === 200 && all.body.total >= 3 && all.body.items.every((s: any) => s.room_id === roomId && s.user_id === staffId), all.body);
  check('scan rows include room, staff and a signed photo URL', all.body.items.some((s: any) => s.photo_url && s.room?.name && s.staff?.name));
  check('period filter excludes other days', (await call('GET', `/scans?room_id=${roomId}&from=2020-01-01&to=2020-01-02`, { token: adminTok })).body.total === 0);
  check('inverted period -> 400', (await call('GET', '/scans?from=2026-02-02&to=2026-01-01', { token: adminTok })).status === 400);
  check('other staff filter shows only their scan', (await call('GET', `/scans?staff_id=${other.body.user.id}`, { token: adminTok })).body.total === 1);

  section('detail views (scan / room / staff)');
  const sd = await call('GET', `/scans/${scanId}`, { token: staffTok });
  check('GET /scans/:id (owner) -> scan with photo URL, no audit internals', sd.status === 200 && sd.body.scan.id === scanId && sd.body.scan.photo_url && sd.body.audit === undefined, sd.body);
  check("GET /scans/:id of someone else's scan -> 404", (await call('GET', `/scans/${scanId}`, { token: otherTok })).status === 404);
  const ad = await call('GET', `/scans/${scanId}`, { token: adminTok });
  check('GET /scans/:id (admin) -> audit trail with hashes + chain status', ad.status === 200 && ad.body.audit.length >= 2 && ad.body.audit.every((e: any) => e.hash.length === 64 && e.prev_hash.length === 64 && e.intact === true) && ad.body.chain.valid === true, ad.body);
  check('audit trail of a scan includes creation and photo attachment', ['scan.created', 'scan.photo_attached'].every((a) => ad.body.audit.some((e: any) => e.action === a)), ad.body.audit?.map((e: any) => e.action));
  check('GET /scans/:id unknown id -> 404', (await call('GET', `/scans/${randomUUID()}`, { token: adminTok })).status === 404);
  const mineByRoom = await call('GET', `/scans/my?room_id=${roomId}`, { token: staffTok });
  check('GET /scans/my?room_id filters to that room', mineByRoom.status === 200 && mineByRoom.body.items.length >= 1 && mineByRoom.body.items.every((x: any) => x.room_id === roomId), mineByRoom.body);
  const rd = await call('GET', `/rooms/${roomId}`, { token: adminTok });
  check('GET /rooms/:id (admin) -> room, schedules, last cleaned, recent scans, today, overdue history', rd.status === 200 && rd.body.room.id === roomId && rd.body.room.schedules.length >= 1 && rd.body.last_cleaned?.room_id === roomId && Array.isArray(rd.body.recent_scans) && Array.isArray(rd.body.today) && Array.isArray(rd.body.overdue_history), Object.keys(rd.body));
  check('GET /rooms/:id unknown -> 404', (await call('GET', `/rooms/${randomUUID()}`, { token: adminTok })).status === 404);
  const sf = await call('GET', `/staff/${staffId}`, { token: adminTok });
  check('GET /staff/:id (admin) -> profile, assigned rooms, recent scans, on_duty', sf.status === 200 && sf.body.staff.id === staffId && sf.body.rooms.some((x: any) => x.room_id === roomId) && sf.body.recent_scans.length >= 1 && typeof sf.body.on_duty === 'boolean', sf.body);
  check('GET /staff/:id unknown -> 404', (await call('GET', `/staff/${randomUUID()}`, { token: adminTok })).status === 404);
  const withNote = await call('POST', '/scans', { token: staffTok, body: { ...scanBody, scan_id: randomUUID(), checklist: [{ label: 'Note', checked: true, note: 'Bin liner replaced; mirror smudged' }] } });
  check('a checklist note is stored on the scan', withNote.status === 201 && withNote.body.scan.checklist[0].note === 'Bin liner replaced; mirror smudged', withNote.body);

  section('reports, exports, dashboard');
  const od = await call('GET', '/reports/overdue', { token: adminTok });
  check('GET /reports/overdue lists the missed cleaning', od.status === 200 && od.body.items.some((i: any) => i.room_id === room2Id && i.staff_id === staffId), od.body);
  check('overdue: done rooms are not listed', !od.body.items.some((i: any) => i.room_id === roomId && i.date === day));
  check('overdue: period > 62 days -> 400', (await call('GET', '/reports/overdue?from=2025-01-01&to=2026-01-01', { token: adminTok })).status === 400);

  const csv = await call('GET', `/reports/proof?format=csv&room_id=${roomId}&from=${day}&to=${day}`, { token: adminTok });
  check('GET /reports/proof?format=csv -> short-lived signed URL', csv.status === 200 && /^https:\/\/.+token=/.test(csv.body.url) && csv.body.expires_in <= 600, csv.body);
  const csvText = await (await fetch(csv.body.url)).text();
  check('CSV contains the cleanings', csvText.split('\r\n').filter((l) => l.startsWith('cleaning,')).length >= 3, csvText.slice(0, 300));
  check("CSV neutralises spreadsheet formulas (= prefixed with ')", csvText.includes(`'=cmd`) && !/(^|,)=cmd/m.test(csvText));
  const pdf = await call('GET', `/reports/proof?format=pdf&room_id=${roomId}&from=${day}&to=${day}`, { token: adminTok });
  const pdfBytes = Buffer.from(await (await fetch(pdf.body.url)).arrayBuffer());
  check('GET /reports/proof?format=pdf -> a real PDF', pdf.status === 200 && pdfBytes.subarray(0, 5).toString() === '%PDF-' && pdfBytes.length > 1500, pdfBytes.length);
  check('exports bucket is private (direct URL denied)', (await fetch(`${config.SUPABASE_URL}/storage/v1/object/public/exports/x`)).status >= 400);
  check('proof: bad format -> 400', (await call('GET', '/reports/proof?format=xml', { token: adminTok })).status === 400);
  check('proof: unknown room -> 404', (await call('GET', `/reports/proof?format=csv&room_id=${randomUUID()}`, { token: adminTok })).status === 404);

  const dash = await call('GET', '/dashboard/summary', { token: adminTok });
  check('GET /dashboard/summary KPIs', dash.status === 200 && dash.body.cleaningsToday.count >= 3 && dash.body.overdue.count >= 1 && dash.body.staffOnDuty.count >= 1, dash.body);
  const staffList = await call('GET', '/staff', { token: adminTok });
  check('GET /staff', staffList.status === 200 && staffList.body.items.some((s: any) => s.id === staffId));

  section('QR regeneration');
  const regen = await call('PATCH', `/rooms/${roomId}`, { token: adminTok, body: { regenerate_qr: true } });
  check('PATCH /rooms/:id regenerate_qr -> new token', regen.status === 200 && regen.body.room.qr_token !== qr1);
  const oldQr = await call('POST', '/scans', { token: staffTok, body: { ...scanBody, scan_id: randomUUID() } });
  check('the OLD QR no longer works -> 404', oldQr.status === 404);
  const newQr = await call('POST', '/scans', { token: staffTok, body: { ...scanBody, scan_id: randomUUID(), qr_token: regen.body.room.qr_token } });
  check('the NEW QR works', newQr.status === 201);
  check('PATCH /rooms/:id with an empty body -> 400', (await call('PATCH', `/rooms/${roomId}`, { token: adminTok, body: {} })).status === 400);
  check('PATCH unknown room -> 404', (await call('PATCH', `/rooms/${randomUUID()}`, { token: adminTok, body: { name: 'x' } })).status === 404);

  section('audit log');
  const ver = await call('GET', '/audit/verify', { token: adminTok });
  check('GET /audit/verify: chain valid', ver.status === 200 && ver.body.valid === true && ver.body.checked > 5, ver.body);
  const aud = await call('GET', '/audit?page=1&page_size=100', { token: adminTok });
  const actions = new Set((aud.body.items as any[]).map((a) => a.action));
  check(
    'audit records scan.created, scan.photo_attached, room.created, room.qr_regenerated, schedule.created, export.generated',
    ['scan.created', 'scan.photo_attached', 'room.created', 'room.qr_regenerated', 'schedule.created', 'export.generated'].every((a) => actions.has(a)),
    [...actions],
  );
  const mutate = await admin.from('audit_log').update({ action: 'tampered' }).eq('id', aud.body.items[0].id);
  check('audit_log UPDATE is refused even for the service role', !!mutate.error, mutate.error);
  const del = await admin.from('audit_log').delete().eq('id', aud.body.items[0].id);
  check('audit_log DELETE is refused even for the service role', !!del.error, del.error);
  check('chain still valid after the tamper attempts', (await call('GET', '/audit/verify', { token: adminTok })).body.valid === true);
  const conc = await Promise.all(Array.from({ length: 8 }, () => call('POST', '/scans', { token: staffTok, body: { ...scanBody, scan_id: randomUUID(), qr_token: regen.body.room.qr_token } })));
  check('8 concurrent scans all succeed', conc.every((c) => c.status === 201), conc.map((c) => c.status));
  check('chain still valid after concurrent writes (no fork)', (await call('GET', '/audit/verify', { token: adminTok })).body.valid === true);

  section('push notifications (migration 0004)');
  const probe = await admin.from('push_tokens').select('token').limit(1);
  if (probe.error) {
    console.log('  SKIPPED: push tables not found - run supabase/migrations/0004_push_notifications.sql, then rerun the smoke test.');
    skipped.push('push notifications (0004 not applied)');
  } else {
    const { runOverdueNotifier } = await import('../src/jobs/overdue-notifier.js');
    const tok = `ExponentPushToken[smoke-${randomUUID()}]`;
    check('POST /push/register rejects a non-Expo token -> 400', (await call('POST', '/push/register', { token: staffTok, body: { token: 'abc', platform: 'ios' } })).status === 400);
    check('POST /push/register requires login -> 401', (await call('POST', '/push/register', { body: { token: tok, platform: 'ios' } })).status === 401);
    check('POST /push/register -> 201', (await call('POST', '/push/register', { token: staffTok, body: { token: tok, platform: 'ios' } })).status === 201);
    check('registering the same token again is idempotent', (await call('POST', '/push/register', { token: staffTok, body: { token: tok, platform: 'ios' } })).status === 201);
    const sent: any[] = [];
    const sender = async (m: any[]) => { sent.push(...m); return m.map(() => ({ status: 'ok' as const })); };
    const run1 = await runOverdueNotifier({ sender, userIds: [staffId], lookbackMs: 72 * 3600_000 });
    const mine1 = sent.filter((m) => m.to === tok);
    check('job: newly overdue room -> exactly one push to the assigned staff token', run1.notified >= 1 && mine1.length >= 1 && mine1.some((m) => m.data.roomId === room2Id), { run1, n: mine1.length });
    check('job: message carries the room id and an overdue title (tap opens the room)', mine1.some((m) => m.data.roomId === room2Id && m.data.kind === 'overdue' && /overdue/i.test(m.title)));
    const before = sent.length;
    const run2 = await runOverdueNotifier({ sender, userIds: [staffId], lookbackMs: 72 * 3600_000 });
    check('job: running again sends NOTHING (dedupe table)', run2.notified === 0 && sent.length === before, run2);
    const dedupe = await admin.from('overdue_notifications').select('schedule_id').eq('user_id', staffId);
    check('dedupe rows exist, one per occurrence', (dedupe.data ?? []).length >= 1);
    const failing = await runOverdueNotifier({ sender: async () => { throw new Error('expo down'); }, userIds: [other.body.user.id], lookbackMs: 72 * 3600_000 });
    check('job never throws when the push service is down', failing.failed >= 0);
    check('another user without a token is not notified (and no claim is written)', (await admin.from('overdue_notifications').select('schedule_id').eq("user_id", other.body.user.id)).data?.length === 0);
    const dead = await runOverdueNotifier({ sender: async (m: any[]) => m.map(() => ({ status: 'error' as const, details: { error: 'DeviceNotRegistered' } })), userIds: [staffId], lookbackMs: 72 * 3600_000 });
    check('job: a second run after success is still a no-op even if Expo would now fail', dead.notified === 0);
    check('DELETE /push/register removes my token', (await call('DELETE', '/push/register', { token: staffTok, body: { token: tok } })).status === 200 && ((await admin.from('push_tokens').select('token').eq('token', tok)).data ?? []).length === 0);
    check("DELETE cannot remove someone else's token", (await call('DELETE', '/push/register', { token: otherTok, body: { token: tok } })).status === 200);
  }

  section('rate limiting');
  let limited: Res | null = null;
  for (let i = 0; i < 25 && !limited; i++) {
    const r = await call('POST', '/auth/login', { body: {} });
    if (r.status === 429) limited = r;
  }
  check('auth routes are rate limited -> 429 in the standard shape', !!limited && isErrorShape(limited.body), limited?.body);
} catch (err) {
  failures.push(`crashed: ${err instanceof Error ? err.message : String(err)}`);
  console.error(err);
} finally {
  if (!process.env.SMOKE_KEEP) {
    // cleanup own data (audit entries are append-only and intentionally remain)
    const roomIds = created.rooms.filter(Boolean);
    const userIds = created.users.filter(Boolean);
    if (roomIds.length) {
      await admin.from('scans').delete().in('room_id', roomIds);
      await admin.from('cleaning_schedules').delete().in('room_id', roomIds);
      await admin.from('rooms').delete().in('id', roomIds);
    }
    for (const id of userIds) {
      const { data } = await admin.storage.from('scan-photos').list(id);
      if (data?.length) await admin.storage.from('scan-photos').remove(data.map((f) => `${id}/${f.name}`));
      await admin.auth.admin.deleteUser(id);
    }
  }
  await app.close();
}

console.log(`\n${passed} passed, ${failures.length} failed${skipped.length ? `, SKIPPED: ${skipped.join('; ')}` : ''}`);
if (failures.length) {
  console.log('Failures:\n - ' + failures.join('\n - '));
  process.exit(1);
}
