/**
 * npm run seed - rerunnable demo data. REFUSES to run when NODE_ENV=production.
 *
 * What it resets: scans, cleaning_schedules, rooms and audit_log (through the guarded
 * reset_demo_data() SQL function - the ONLY way audit rows can ever be removed, executable by
 * service_role only, never exposed by the API) plus the demo users' photos in scan-photos.
 * Demo users are updated in place. History is written in chronological order through
 * append_audit(), so the hash chain it produces verifies.
 */
import { createHash, randomUUID } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { config } from '../src/config.js';
import { windowBounds, occursOn, type ScheduleLike } from '../src/lib/status.js';
import { addDays, localDateOf, tzOffsetMs, type LocalDate } from '../src/lib/tz.js';
import { admin, unwrap } from '../src/lib/supabase.js';

if (config.NODE_ENV === 'production') {
  console.error('Refusing to seed: NODE_ENV=production.');
  process.exit(1);
}

const TZ = config.APP_TIMEZONE;
const PASSWORD = 'Demo#Pass2026!';
const HISTORY_DAYS = 7;
const NOW = Date.now();

// ---------- deterministic randomness ----------------------------------------
let seedState = 20260101;
function rand(): number {
  seedState = (seedState + 0x6d2b79f5) | 0;
  let t = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---------- tiny PNG encoder (demo proof photos) -----------------------------
function png(width: number, height: number, hue: number): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const i = row + 1 + x * 3;
      const shade = 0.55 + 0.45 * (y / height);
      const band = Math.floor(x / 40 + y / 40) % 2 === 0 ? 1 : 0.9;
      raw[i] = Math.round((120 + hue * 0.4) * shade * band);
      raw[i + 1] = Math.round((150 + ((hue * 7) % 80)) * shade * band);
      raw[i + 2] = Math.round((190 - hue * 0.3) * shade * band);
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- demo definition ---------------------------------------------------
const USERS = [
  { key: 'admin', email: 'admin@orderking.test', name: 'Amira Admin', role: 'admin' },
  { key: 's1', email: 'staff@orderking.test', name: 'Sara Ahmed', role: 'staff' },
  { key: 's2', email: 'staff2@orderking.test', name: 'Omar Khaled', role: 'staff' },
  { key: 's3', email: 'staff3@orderking.test', name: 'Mona Fathy', role: 'staff' },
] as const;
type UserKey = (typeof USERS)[number]['key'];

const ROOMS = [
  ['Main Lobby', 1], ['Reception Restroom', 1], ['Conference Room A', 1], ['Conference Room B', 1], ['Kitchen', 1], ['Storage Room', 1],
  ['Open Office', 2], ['Meeting Room 1', 2], ['Meeting Room 2', 2], ['Restroom 2F', 2], ['Break Room', 2], ['Server Corridor', 2],
] as const;

type Window = string | 'overdue-now' | 'due-now' | 'upcoming';
interface ScheduleDef {
  room: (typeof ROOMS)[number][0];
  who: UserKey;
  freq: 'daily' | 'weekdays' | 'weekly';
  days?: number[];
  start: Window;
  end?: string;
  /** skip the most recent completed past occurrence -> a missed cleaning in the history */
  missLastPast?: boolean;
  missDaysAgo?: number;
}
const SCHEDULES: ScheduleDef[] = [
  { room: 'Main Lobby', who: 's1', freq: 'daily', start: '06:30', end: '08:00' },
  { room: 'Main Lobby', who: 's1', freq: 'daily', start: '17:00', end: '18:30' },
  { room: 'Reception Restroom', who: 's1', freq: 'daily', start: '08:00', end: '10:00' },
  { room: 'Conference Room B', who: 's1', freq: 'daily', start: 'overdue-now' }, // today: overdue
  { room: 'Open Office', who: 's1', freq: 'daily', start: 'due-now' }, // today: in progress
  { room: 'Conference Room A', who: 's2', freq: 'weekdays', start: '09:00', end: '11:00' },
  { room: 'Kitchen', who: 's2', freq: 'daily', start: '10:00', end: '12:00', missDaysAgo: 3 }, // missed cleaning
  { room: 'Restroom 2F', who: 's2', freq: 'daily', start: '18:00', end: '20:00' },
  { room: 'Break Room', who: 's2', freq: 'daily', start: 'upcoming' },
  { room: 'Storage Room', who: 's3', freq: 'weekly', days: [1, 4], start: '13:00', end: '15:00' },
  { room: 'Meeting Room 1', who: 's3', freq: 'weekdays', start: '12:00', end: '14:00' },
  { room: 'Meeting Room 2', who: 's3', freq: 'weekdays', start: '14:00', end: '16:00', missLastPast: true },
  { room: 'Server Corridor', who: 's3', freq: 'daily', start: '22:00', end: '02:00' }, // crosses midnight
];

const CHECKLIST = ['Floor cleaned', 'Trash emptied', 'Surfaces wiped', 'Supplies restocked'];

const hhmm = (ms: number): string => {
  const rounded = Math.round(ms / 300000) * 300000;
  const wall = new Date(rounded + tzOffset(rounded));
  return `${String(wall.getUTCHours()).padStart(2, '0')}:${String(wall.getUTCMinutes()).padStart(2, '0')}`;
};
const tzOffset = (ms: number): number => tzOffsetMs(TZ, ms);

function resolveWindow(def: ScheduleDef): { start: string; end: string } {
  const min = 60_000;
  switch (def.start) {
    case 'overdue-now': return { start: hhmm(NOW - 150 * min), end: hhmm(NOW - 35 * min) };
    case 'due-now': return { start: hhmm(NOW - 40 * min), end: hhmm(NOW + 110 * min) };
    case 'upcoming': return { start: hhmm(NOW + 70 * min), end: hhmm(NOW + 190 * min) };
    default: return { start: def.start, end: def.end! };
  }
}

// ---------- helpers -----------------------------------------------------------
async function ensureUser(u: (typeof USERS)[number]): Promise<string> {
  const list = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (list.error) throw new Error(`listUsers: ${list.error.message}`);
  const found = list.data.users.find((x) => x.email?.toLowerCase() === u.email);
  let id: string;
  if (found) {
    const { error } = await admin.auth.admin.updateUserById(found.id, { password: PASSWORD, email_confirm: true, user_metadata: { name: u.name } });
    if (error) throw new Error(`updateUser ${u.email}: ${error.message}`);
    id = found.id;
  } else {
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password: PASSWORD, email_confirm: true, user_metadata: { name: u.name } });
    if (error || !data.user) throw new Error(`createUser ${u.email}: ${error?.message}`);
    id = data.user.id;
  }
  // service role may set the role (API users cannot - see guard_profile_columns trigger)
  unwrap(await admin.from('profiles').upsert({ id, email: u.email, name: u.name, role: u.role }, { onConflict: 'id' }), `profile ${u.email}`);
  return id;
}

async function clearPhotos(userIds: string[]): Promise<void> {
  for (const id of userIds) {
    const { data } = await admin.storage.from('scan-photos').list(id, { limit: 1000 });
    if (data?.length) await admin.storage.from('scan-photos').remove(data.map((f) => `${id}/${f.name}`));
  }
}

interface Event {
  at: number;
  run: () => Promise<void>;
}

async function main(): Promise<void> {
  console.log(`Seeding (timezone ${TZ}) ...`);
  const ids = {} as Record<UserKey, string>;
  for (const u of USERS) ids[u.key] = await ensureUser(u);
  const logRows = await admin.from('audit_log').select('id', { count: 'exact', head: true });
  if (logRows.error) throw new Error(`audit_log: ${logRows.error.message}`);
  if ((logRows.count ?? 0) > 0) {
    // audit_log is append-only: only the guarded SQL function may clear it (needs 0003 on older DBs)
    const reset = await admin.rpc('reset_demo_data');
    if (reset.error) {
      const hint = reset.error.code === '21000' ? '\n  -> run supabase/migrations/0003_fix_reset_demo_data.sql in the Supabase SQL editor, then rerun the seed.' : '';
      throw new Error(`reset_demo_data failed: ${reset.error.code} ${reset.error.message}${hint}`);
    }
  }
  // idempotent for data without audit rows too (the function above already did this when it ran)
  unwrap(await admin.from('scans').delete().not('id', 'is', null), 'clear scans');
  unwrap(await admin.from('cleaning_schedules').delete().not('id', 'is', null), 'clear schedules');
  unwrap(await admin.from('rooms').delete().not('id', 'is', null), 'clear rooms');
  await clearPhotos(Object.values(ids)); // only after the data reset succeeded

  const created = NOW - (HISTORY_DAYS + 1) * 86_400_000;
  const roomId = new Map<string, string>();
  const events: Event[] = [];
  const audit = (at: number, action: string, actor: string | null, details: Record<string, unknown>, scanId: string | null = null) =>
    async (): Promise<void> => {
      unwrap(await admin.rpc('append_audit', { p_scan_id: scanId, p_actor_id: actor, p_action: action, p_details: details, p_created_at: new Date(at).toISOString() }), action);
    };

  // rooms
  for (const [i, [name, floor]] of ROOMS.entries()) {
    const row = unwrap(
      await admin.from('rooms').insert({ name, floor, qr_token: Buffer.from(createHash('sha256').update(randomUUID()).digest()).toString('base64url'), created_at: new Date(created).toISOString() }).select('id').single<{ id: string }>(),
      `room ${name}`,
    );
    roomId.set(name, row.id);
    events.push({ at: created + i * 1000, run: audit(created + i * 1000, 'room.created', ids.admin, { room_id: row.id, name, floor }) });
  }

  // schedules
  interface Seeded { def: ScheduleDef; like: ScheduleLike; start: string; end: string }
  const seeded: Seeded[] = [];
  for (const [i, def] of SCHEDULES.entries()) {
    const w = resolveWindow(def);
    const row = unwrap(
      await admin.from('cleaning_schedules').insert({
        room_id: roomId.get(def.room)!, assigned_to: ids[def.who], frequency: def.freq,
        days_of_week: def.freq === 'weekly' ? def.days : null, window_start: w.start, window_end: w.end,
        created_at: new Date(created).toISOString(),
      }).select('id').single<{ id: string }>(),
      `schedule ${def.room}`,
    );
    seeded.push({
      def, start: w.start, end: w.end,
      like: { id: row.id, room_id: roomId.get(def.room)!, assigned_to: ids[def.who], frequency: def.freq, days_of_week: def.freq === 'weekly' ? (def.days ?? null) : null, window_start: w.start, window_end: w.end, is_active: true, created_at: new Date(created).toISOString() },
    });
    const at = created + 60_000 + i * 1000;
    events.push({ at, run: audit(at, 'schedule.created', ids.admin, { schedule_id: row.id, room_id: roomId.get(def.room), assigned_to: ids[def.who], frequency: def.freq, window: `${w.start}-${w.end}` }) });
  }

  // one week of history + today
  const today = localDateOf(NOW, TZ);
  let scanCount = 0;
  let missed = 0;
  const photoCandidates: { scanId: string; userId: string; at: number }[] = [];
  for (const s of seeded) {
    let lastPastBack: number | null = null;
    if (s.def.missLastPast) {
      for (let b = 1; b <= HISTORY_DAYS; b++) {
        if (occursOn(s.like, addDays(today, -b))) { lastPastBack = b; break; }
      }
    }
    for (let back = HISTORY_DAYS; back >= 0; back--) {
      const day: LocalDate = addDays(today, -back);
      if (!occursOn(s.like, day)) continue;
      const { startMs, endMs } = windowBounds(s.like, day, TZ);
      if (startMs > NOW) continue; // not started yet today
      const inProgress = endMs > NOW;
      if (inProgress) continue; // due now: leave it open
      // missed cleanings
      if (s.def.missDaysAgo === back) { missed++; continue; }
      if (s.def.missLastPast && back === lastPastBack) { missed++; continue; }
      if (s.def.start === 'overdue-now' && back === 0) { missed++; continue; } // overdue today
      const window = endMs - startMs;
      const scannedAt = Math.round(startMs + window * (0.1 + rand() * 0.75));
      const offline = rand() < 0.18; // some were queued offline and synced later
      const syncedAt = scannedAt + (offline ? Math.round((20 + rand() * 90) * 60_000) : 2000 + Math.round(rand() * 3000));
      const scanId = randomUUID();
      const checklist = CHECKLIST.map((label) => ({ label, checked: rand() > 0.12 }));
      const userId = ids[s.def.who];
      const finalSync = Math.min(syncedAt, NOW);
      events.push({
        at: finalSync,
        run: async () => {
          unwrap(await admin.from('scans').insert({ id: scanId, room_id: s.like.room_id, user_id: userId, scanned_at: new Date(scannedAt).toISOString(), synced_at: new Date(finalSync).toISOString(), checklist, created_at: new Date(finalSync).toISOString() }), 'scan insert');
          await audit(finalSync, 'scan.created', userId, { room_id: s.like.room_id, scanned_at: new Date(scannedAt).toISOString(), checklist_items: checklist.length }, scanId)();
        },
      });
      scanCount++;
      if (rand() < 0.35) photoCandidates.push({ scanId, userId, at: finalSync });
    }
  }
  // photos for a subset (and always for today's cleanings so the preview is demoable)
  let photoCount = 0;
  for (const p of photoCandidates) {
    if (photoCount >= 14) break;
    photoCount++;
    const path = `${p.userId}/${p.scanId}.png`;
    const bytes = png(480, 320, Math.floor(rand() * 255));
    const at = p.at + 25_000;
    events.push({
      at,
      run: async () => {
        const up = await admin.storage.from('scan-photos').upload(path, bytes, { contentType: 'image/png', upsert: true });
        if (up.error) throw new Error(`photo upload: ${up.error.message}`);
        unwrap(await admin.from('scans').update({ photo_path: path }).eq('id', p.scanId), 'photo attach');
        await audit(Math.min(at, NOW), 'scan.photo_attached', p.userId, { path, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }, p.scanId)();
      },
    });
  }

  events.sort((a, b) => a.at - b.at);
  for (const e of events) await e.run();

  // verify
  const chain = unwrap(await admin.rpc('verify_audit_chain'), 'verify') as { valid: boolean; checked: number };

  console.log(`\nRooms: ${ROOMS.length} on 2 floors | schedules: ${SCHEDULES.length} | scans: ${scanCount} (${photoCount} with photo) | missed: ${missed}+`);
  console.log(`Audit chain: ${chain.valid ? 'VALID' : 'BROKEN'} (${chain.checked} entries)`);
  console.log('\nDemo accounts (password for all: ' + PASSWORD + ')');
  for (const u of USERS) console.log(`  ${u.role.padEnd(5)} ${u.email.padEnd(24)} ${u.name}${u.email === 'staff@orderking.test' ? '   <- mobile demo' : ''}${u.email === 'admin@orderking.test' ? '   <- dashboard demo' : ''}`);
  const near = new Date(NOW).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  console.log(`\nSeeded at ${near} ${TZ}: windows marked overdue-now / due-now / upcoming were generated relative to this moment.`);
  console.log('Rerun `npm run seed` any time to refresh them (statuses are time-dependent).');
  if (!chain.valid) process.exit(1);
}

main().catch((e) => {
  console.error('Seed failed:', e instanceof Error ? e.message : e, (e as { cause?: unknown }).cause ?? '');
  process.exit(1);
});
