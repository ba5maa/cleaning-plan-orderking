import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * Runs the REAL migrations in an in-memory Postgres (PGlite) against minimal stubs of the
 * Supabase-provided pieces (auth.users, storage.buckets, roles). This tests the hash chain,
 * append-only triggers and scan idempotency exactly as they are deployed.
 */
const migrations = ['0001_schema.sql', '0002_grants.sql', '0003_fix_reset_demo_data.sql', '0004_push_notifications.sql'].map((f) =>
  readFileSync(resolve(import.meta.dirname, '../../supabase/migrations', f), 'utf8'),
);

const USER = '00000000-0000-0000-0000-0000000000a1';
let db: PGlite;
let roomId: string;

const rows = async <T>(sql: string, params: unknown[] = []): Promise<T[]> => (await db.query<T>(sql, params)).rows;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create publication supabase_realtime;
  `);
  for (const sql of migrations) await db.exec(sql);
  await db.exec(`insert into auth.users (id, email) values ('${USER}', 'staff@orderking.test')`);
  roomId = (await rows<{ id: string }>(`insert into rooms (name, floor) values ('Room 1', 1) returning id`))[0]!.id;
});

describe('audit hash chain', () => {
  it('links every entry to the previous one and verifies', async () => {
    for (let i = 0; i < 5; i++) {
      await db.query(`select create_scan($1, $2, $3, now(), '[]')`, [crypto.randomUUID(), roomId, USER]);
    }
    const chain = await rows<{ id: number; prev_hash: string; hash: string }>(`select id, prev_hash, hash from audit_log order by id`);
    expect(chain[0]?.prev_hash).toBe('0'.repeat(64));
    for (let i = 1; i < chain.length; i++) expect(chain[i]?.prev_hash).toBe(chain[i - 1]?.hash);
    const [v] = await rows<{ v: { valid: boolean; checked: number } }>(`select verify_audit_chain() v`);
    expect(v?.v.valid).toBe(true);
    expect(v?.v.checked).toBe(chain.length);
  });

  it('does not fork under concurrent writers', async () => {
    await Promise.all(
      Array.from({ length: 10 }, () =>
        db.query(`select create_scan($1, $2, $3, now(), '[]')`, [crypto.randomUUID(), roomId, USER]),
      ),
    );
    const prevs = await rows<{ prev_hash: string }>(`select prev_hash from audit_log`);
    expect(new Set(prevs.map((p) => p.prev_hash)).size).toBe(prevs.length); // no two entries share a parent
    const [v] = await rows<{ v: { valid: boolean } }>(`select verify_audit_chain() v`);
    expect(v?.v.valid).toBe(true);
  });

  it('reports the first broken link when an entry is tampered with', async () => {
    await db.exec(`alter table audit_log disable trigger user`);
    await db.exec(`update audit_log set details = '{"forged":true}' where id = 3`);
    await db.exec(`alter table audit_log enable trigger user`);
    const [v] = await rows<{ v: { valid: boolean; broken_at_id: number; reason: string } }>(`select verify_audit_chain() v`);
    expect(v?.v.valid).toBe(false);
    expect(v?.v.broken_at_id).toBe(3);
    expect(v?.v.reason).toMatch(/modified/);
  });

  it('detects a removed entry as a broken prev_hash link', async () => {
    await db.exec(`alter table audit_log disable trigger user`);
    await db.exec(`delete from audit_log where id = 2`);
    await db.exec(`alter table audit_log enable trigger user`);
    const [v] = await rows<{ v: { valid: boolean; broken_at_id: number } }>(`select verify_audit_chain() v`);
    expect(v?.v.valid).toBe(false);
    expect(v?.v.broken_at_id).toBe(3);
  });
});

describe('append-only audit_log', () => {
  it.each(['update audit_log set action = \'x\'', 'delete from audit_log', 'truncate audit_log'])('blocks: %s', async (sql) => {
    await expect(db.exec(sql)).rejects.toThrow(/append-only/);
  });

  it('reset_demo_data clears it, and refuses when demo reset is disabled', async () => {
    await db.exec(`select reset_demo_data()`);
    expect((await rows<{ n: number }>(`select count(*)::int n from audit_log`))[0]?.n).toBe(0);
    await db.exec(`update app_config set value = 'false' where key = 'demo_reset_enabled'`);
    await expect(db.exec(`select reset_demo_data()`)).rejects.toThrow(/disabled/);
    await expect(db.exec(`select append_audit(null, null, 'x', '{}', now())`)).rejects.toThrow(/disabled/);
    await db.exec(`update app_config set value = 'true' where key = 'demo_reset_enabled'`);
  });
});

describe('scan idempotency', () => {
  beforeAll(async () => {
    roomId = (await rows<{ id: string }>(`insert into rooms (name, floor) values ('Room 2', 2) returning id`))[0]!.id;
  });

  it('replaying the same scan_id returns the existing scan and writes no second audit row', async () => {
    const id = crypto.randomUUID();
    const first = await rows<{ r: { created: boolean } }>(`select create_scan($1, $2, $3, now(), '[]') r`, [id, roomId, USER]);
    const second = await rows<{ r: { created: boolean; scan: { id: string } } }>(`select create_scan($1, $2, $3, now(), '[]') r`, [id, roomId, USER]);
    expect(first[0]?.r.created).toBe(true);
    expect(second[0]?.r.created).toBe(false);
    expect(second[0]?.r.scan.id).toBe(id);
    expect((await rows<{ n: number }>(`select count(*)::int n from scans where id = $1`, [id]))[0]?.n).toBe(1);
    expect((await rows<{ n: number }>(`select count(*)::int n from audit_log where scan_id = $1`, [id]))[0]?.n).toBe(1);
  });

  it('survives concurrent duplicates of the same scan_id', async () => {
    const id = crypto.randomUUID();
    const res = await Promise.all(
      Array.from({ length: 6 }, () => db.query<{ r: { created: boolean } }>(`select create_scan($1, $2, $3, now(), '[]') r`, [id, roomId, USER])),
    );
    expect(res.filter((r) => r.rows[0]?.r.created).length).toBe(1);
    expect((await rows<{ n: number }>(`select count(*)::int n from scans where id = $1`, [id]))[0]?.n).toBe(1);
  });

  it('attaches a photo once', async () => {
    const id = crypto.randomUUID();
    await db.query(`select create_scan($1, $2, $3, now(), '[]')`, [id, roomId, USER]);
    const a = await rows<{ ok: boolean }>(`select attach_scan_photo($1, $2, 'p.jpg', 'abc', 10) ok`, [id, USER]);
    const b = await rows<{ ok: boolean }>(`select attach_scan_photo($1, $2, 'q.jpg', 'def', 10) ok`, [id, USER]);
    expect([a[0]?.ok, b[0]?.ok]).toEqual([true, false]);
  });

  describe('push tables (migration 0004)', () => {
    it('dedupes: a second claim of the same occurrence is a no-op, so one push per occurrence', async () => {
      const { rows } = await db.query<{ id: string }>("select id from public.profiles limit 1");
      const uid = rows[0]?.id ?? USER;
      const room = await db.query<{ id: string }>("insert into public.rooms(name, floor, qr_token) values ('Push Room', 1, 'push-token-' || gen_random_uuid()) returning id");
      const sched = await db.query<{ id: string }>("insert into public.cleaning_schedules(room_id, assigned_to, frequency, window_start, window_end) values ($1, $2, 'daily', '08:00', '09:00') returning id", [room.rows[0]!.id, uid]);
      const claim = (): Promise<{ rows: unknown[] }> => db.query("insert into public.overdue_notifications(schedule_id, occurrence_date, user_id) values ($1, '2026-03-02', $2) on conflict do nothing returning schedule_id", [sched.rows[0]!.id, uid]);
      expect((await claim()).rows).toHaveLength(1);
      expect((await claim()).rows).toHaveLength(0);
    });

    it('rejects a token that is not an Expo push token, and keeps one row per token', async () => {
      const { rows } = await db.query<{ id: string }>("select id from public.profiles limit 1");
      const uid = rows[0]?.id ?? USER;
      await expect(db.query("insert into public.push_tokens(token, user_id, platform) values ('abc', $1, 'ios')", [uid])).rejects.toThrow();
      await db.query("insert into public.push_tokens(token, user_id, platform) values ('ExponentPushToken[x1]', $1, 'ios')", [uid]);
      await expect(db.query("insert into public.push_tokens(token, user_id, platform) values ('ExponentPushToken[x1]', $1, 'android')", [uid])).rejects.toThrow();
    });
  });
});
