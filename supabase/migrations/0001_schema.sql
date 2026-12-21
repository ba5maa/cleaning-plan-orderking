-- =============================================================================
-- OrderKing Cleaning Plan Manager - 0001 schema, RLS, triggers, storage, realtime
-- Run in the Supabase SQL editor (whole file, once). Run 0002_grants.sql after it.
-- =============================================================================

-- ---------- enums ------------------------------------------------------------
do $$ begin
  create type public.user_role as enum ('staff', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.schedule_frequency as enum ('daily', 'weekdays', 'weekly');
exception when duplicate_object then null; end $$;

-- ---------- helpers ----------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Role of the caller as reported by the API gateway ('anon' | 'authenticated' |
-- 'service_role'). NULL/'' when running as a database owner (SQL editor, migrations).
create or replace function public.request_role() returns text
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    nullif(current_setting('request.jwt.claim.role', true), ''),
    ''
  );
$$;

-- ---------- profiles ---------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  name        text not null default '' check (char_length(name) <= 100),
  role        public.user_role not null default 'staff',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- is_admin() reads the role from the DB profile (never from client input / JWT claims).
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- Signup trigger: every new auth user gets a profile with the LOWEST role.
-- Admins are promoted out-of-band (SQL editor or the seed script via service role).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, role)
  values (
    new.id,
    new.email,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(coalesce(new.email, ''), '@', 1)), 100),
    'staff'
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Role-escalation guard. Callers coming through the API gateway as anon/authenticated
-- can never set a role other than 'staff', never change a role, never change identity
-- columns. The service role (backend/seed) and the SQL editor are not affected.
create or replace function public.guard_profile_columns() returns trigger
language plpgsql as $$
begin
  if public.request_role() in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.role := 'staff';
    else
      if new.role is distinct from old.role then
        raise exception 'Changing a role is not allowed' using errcode = '42501';
      end if;
      if new.id is distinct from old.id or new.email is distinct from old.email then
        raise exception 'Changing identity columns is not allowed' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists profiles_guard_columns on public.profiles;
create trigger profiles_guard_columns before insert or update on public.profiles
  for each row execute function public.guard_profile_columns();

-- ---------- rooms ------------------------------------------------------------
create table if not exists public.rooms (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 100),
  floor       integer not null check (floor between -5 and 200),
  -- 128 bits x2 of randomness, hex, url-safe. The backend generates base64url tokens
  -- itself; this default is a safety net for rows inserted by hand.
  qr_token    text not null unique
              default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (char_length(qr_token) >= 32)
);
create unique index if not exists rooms_floor_name_key on public.rooms (floor, lower(name));

drop trigger if exists rooms_set_updated_at on public.rooms;
create trigger rooms_set_updated_at before update on public.rooms
  for each row execute function public.set_updated_at();

-- ---------- cleaning_schedules ----------------------------------------------
-- window_start / window_end are LOCAL wall-clock times in APP_TIMEZONE.
-- window_end < window_start means the window crosses midnight (22:00 -> 02:00).
-- days_of_week uses ISO numbering: 1 = Monday ... 7 = Sunday (weekly only).
create table if not exists public.cleaning_schedules (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.rooms (id) on delete cascade,
  assigned_to   uuid not null references public.profiles (id) on delete restrict,
  frequency     public.schedule_frequency not null,
  days_of_week  smallint[],
  window_start  time not null,
  window_end    time not null,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (window_start <> window_end),
  check (
    (frequency = 'weekly'
       and days_of_week is not null
       and cardinality(days_of_week) between 1 and 7
       and days_of_week <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[])
    or (frequency <> 'weekly' and days_of_week is null)
  )
);
create index if not exists cleaning_schedules_room_idx on public.cleaning_schedules (room_id);
create index if not exists cleaning_schedules_assignee_idx on public.cleaning_schedules (assigned_to) where is_active;

drop trigger if exists cleaning_schedules_set_updated_at on public.cleaning_schedules;
create trigger cleaning_schedules_set_updated_at before update on public.cleaning_schedules
  for each row execute function public.set_updated_at();

-- ---------- scans ------------------------------------------------------------
-- id IS the client-generated scan_id (uuid): that primary key is what makes
-- POST /scans and the offline sync idempotent.
create table if not exists public.scans (
  id          uuid primary key,
  room_id     uuid not null references public.rooms (id) on delete restrict,
  user_id     uuid not null references public.profiles (id) on delete restrict,
  scanned_at  timestamptz not null,                 -- device clock, when the QR was scanned
  synced_at   timestamptz not null default now(),   -- SERVER clock, when we stored it
  checklist   jsonb not null default '[]'::jsonb check (jsonb_typeof(checklist) = 'array'),
  photo_path  text,                                 -- object key inside private bucket scan-photos
  created_at  timestamptz not null default now()
);
create index if not exists scans_room_time_idx on public.scans (room_id, scanned_at desc);
create index if not exists scans_user_time_idx on public.scans (user_id, scanned_at desc);
create index if not exists scans_time_idx on public.scans (scanned_at desc);

-- ---------- audit_log (append-only, hash chained) ----------------------------
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  scan_id     uuid,   -- intentionally NO foreign key: the log must outlive anything it describes
  actor_id    uuid,
  action      text not null,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default clock_timestamp(),
  prev_hash   text not null,
  hash        text not null unique
);
create index if not exists audit_log_scan_idx on public.audit_log (scan_id);

create or replace function public.audit_log_block_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_log is append-only: % is not allowed', tg_op using errcode = '42501';
end $$;

drop trigger if exists audit_log_no_update on public.audit_log;
create trigger audit_log_no_update before update on public.audit_log
  for each row execute function public.audit_log_block_mutation();
drop trigger if exists audit_log_no_delete on public.audit_log;
create trigger audit_log_no_delete before delete on public.audit_log
  for each row execute function public.audit_log_block_mutation();
drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function public.audit_log_block_mutation();

-- Canonical payload. jsonb text output is deterministic (sorted keys), the timestamp
-- is rendered as fixed-width UTC with microseconds. Used by BOTH writer and verifier.
create or replace function public.audit_canonical(
  p_scan_id uuid, p_actor_id uuid, p_action text, p_details jsonb, p_created_at timestamptz
) returns text language sql stable set search_path = public as $$
  select jsonb_build_object(
    'scan_id',    p_scan_id,
    'actor_id',   p_actor_id,
    'action',     p_action,
    'details',    coalesce(p_details, '{}'::jsonb),
    'created_at', to_char(p_created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  )::text;
$$;

create or replace function public.audit_hash(p_prev text, p_canonical text) returns text
language sql immutable as $$
  select encode(sha256(convert_to(p_prev || '|' || p_canonical, 'UTF8')), 'hex');
$$;

-- Appends one row. The advisory lock serialises writers for the rest of the
-- transaction, so two concurrent scans can never read the same "previous" hash and
-- fork the chain.
create or replace function public.append_audit(
  p_scan_id uuid, p_actor_id uuid, p_action text, p_details jsonb default '{}'::jsonb,
  p_created_at timestamptz default null
) returns public.audit_log
language plpgsql security definer set search_path = public as $$
declare
  v_prev text;
  v_ts   timestamptz;
  v_row  public.audit_log;
begin
  -- Back-dating is only for the demo seed and is gated by the same switch as the reset.
  if p_created_at is not null then
    perform public.assert_demo_reset_enabled();
  end if;

  perform pg_advisory_xact_lock(hashtextextended('orderking.audit_log', 0));

  select hash into v_prev from public.audit_log order by id desc limit 1;
  v_prev := coalesce(v_prev, repeat('0', 64));
  v_ts   := coalesce(p_created_at, clock_timestamp());

  insert into public.audit_log (scan_id, actor_id, action, details, created_at, prev_hash, hash)
  values (
    p_scan_id, p_actor_id, p_action, coalesce(p_details, '{}'::jsonb), v_ts, v_prev,
    public.audit_hash(v_prev, public.audit_canonical(p_scan_id, p_actor_id, p_action, p_details, v_ts))
  )
  returning * into v_row;

  return v_row;
end $$;

-- Recomputes the whole chain, reports the first broken link.
create or replace function public.verify_audit_chain() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r        record;
  v_prev   text := repeat('0', 64);
  v_count  bigint := 0;
begin
  for r in select * from public.audit_log order by id loop
    v_count := v_count + 1;
    if r.prev_hash is distinct from v_prev then
      return jsonb_build_object('valid', false, 'checked', v_count, 'broken_at_id', r.id,
        'reason', 'prev_hash does not match the hash of the previous entry (entry removed, inserted or reordered)');
    end if;
    if r.hash is distinct from public.audit_hash(r.prev_hash,
         public.audit_canonical(r.scan_id, r.actor_id, r.action, r.details, r.created_at)) then
      return jsonb_build_object('valid', false, 'checked', v_count, 'broken_at_id', r.id,
        'reason', 'hash does not match the entry contents (entry was modified)');
    end if;
    v_prev := r.hash;
  end loop;
  return jsonb_build_object('valid', true, 'checked', v_count, 'head_hash', v_prev);
end $$;

-- ---------- atomic scan operations (called only by the backend, service role) --
-- Insert scan + audit row in ONE transaction. Replays of the same scan id are a no-op
-- and return the existing row with created = false (this is the idempotency core).
create or replace function public.create_scan(
  p_id uuid, p_room_id uuid, p_user_id uuid, p_scanned_at timestamptz, p_checklist jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_scan    public.scans;
  v_created boolean := false;
begin
  insert into public.scans (id, room_id, user_id, scanned_at, checklist)
  values (p_id, p_room_id, p_user_id, p_scanned_at, coalesce(p_checklist, '[]'::jsonb))
  on conflict (id) do nothing
  returning * into v_scan;

  if found then
    v_created := true;
    perform public.append_audit(
      v_scan.id, p_user_id, 'scan.created',
      jsonb_build_object(
        'room_id', p_room_id,
        'scanned_at', to_char(p_scanned_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'checklist_items', jsonb_array_length(coalesce(p_checklist, '[]'::jsonb))
      )
    );
  else
    select * into v_scan from public.scans where id = p_id;
  end if;

  return jsonb_build_object('created', v_created, 'scan', to_jsonb(v_scan));
end $$;

-- Attaches the proof photo once. Returns true if attached now, false if the scan
-- already had a photo (retries are harmless, the first photo is immutable proof).
create or replace function public.attach_scan_photo(
  p_scan_id uuid, p_actor_id uuid, p_path text, p_sha256 text, p_bytes integer
) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  update public.scans set photo_path = p_path
   where id = p_scan_id and photo_path is null
  returning id into v_id;

  if v_id is null then
    return false;
  end if;

  perform public.append_audit(
    p_scan_id, p_actor_id, 'scan.photo_attached',
    jsonb_build_object('path', p_path, 'sha256', p_sha256, 'bytes', p_bytes)
  );
  return true;
end $$;

-- ---------- demo reset (seed only) -------------------------------------------
create table if not exists public.app_config (
  key   text primary key,
  value text not null
);
insert into public.app_config (key, value) values ('demo_reset_enabled', 'true')
  on conflict (key) do nothing;

create or replace function public.assert_demo_reset_enabled() returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce((select value from public.app_config where key = 'demo_reset_enabled'), 'false') <> 'true' then
    raise exception 'Demo reset/back-dating is disabled on this database (app_config.demo_reset_enabled <> true)'
      using errcode = '42501';
  end if;
end $$;

-- The ONLY way audit_log rows can disappear. Used by `npm run seed`, never exposed by
-- the API, executable by service_role only, refuses unless app_config says it is a
-- demo database. Disables the append-only triggers inside one transaction and
-- re-enables them before returning (an error rolls the DDL back as well).
create or replace function public.reset_demo_data() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_demo_reset_enabled();

  alter table public.audit_log disable trigger user;
  delete from public.audit_log where true;  -- 'where true': Supabase enables pg_safeupdate
  alter table public.audit_log enable trigger user;
  alter table public.audit_log alter column id restart with 1;

  delete from public.scans where true;
  delete from public.cleaning_schedules where true;
  delete from public.rooms where true;
end $$;

-- ---------- row level security ----------------------------------------------
alter table public.profiles            enable row level security;
alter table public.rooms               enable row level security;
alter table public.cleaning_schedules  enable row level security;
alter table public.scans               enable row level security;
alter table public.audit_log           enable row level security;
alter table public.app_config          enable row level security;  -- no policies: service role only

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Staff never read rooms directly (qr_token is a credential); they go through the API.
drop policy if exists rooms_admin_all on public.rooms;
create policy rooms_admin_all on public.rooms for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists schedules_admin_all on public.cleaning_schedules;
create policy schedules_admin_all on public.cleaning_schedules for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists schedules_staff_select on public.cleaning_schedules;
create policy schedules_staff_select on public.cleaning_schedules for select to authenticated
  using (assigned_to = auth.uid());

-- Scans are written only by the backend (service role). Readers: owner or admin.
drop policy if exists scans_select on public.scans;
create policy scans_select on public.scans for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists audit_log_admin_select on public.audit_log;
create policy audit_log_admin_select on public.audit_log for select to authenticated
  using (public.is_admin());

-- ---------- storage buckets (private) ---------------------------------------
-- No storage.objects policies are created on purpose: only the backend (service role)
-- reads/writes, and clients receive short-lived signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('scan-photos', 'scan-photos', false, 5242880,  array['image/jpeg', 'image/png', 'image/webp']),
  ('exports',     'exports',     false, 20971520, array['application/pdf', 'text/csv'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------- realtime (optional live scan feed on the dashboard) -------------
-- RLS applies to realtime: only admins (scans_select policy) receive other users' scans.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'scans') then
    alter publication supabase_realtime add table public.scans;
  end if;
end $$;
