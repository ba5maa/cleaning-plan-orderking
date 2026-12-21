-- =============================================================================
-- 0004 push notifications for overdue rooms.
--   push_tokens           one row per Expo push token (a phone), owned by a user
--   overdue_notifications dedupe table: ONE row per overdue occurrence = at most one push per occurrence
-- Both are written only by the backend (service_role). Staff can see/remove their own tokens.
-- Run AFTER 0001-0003, in the Supabase SQL editor.
-- =============================================================================

create table if not exists public.push_tokens (
  token        text primary key check (token ~ '^(Expo|Exponent)PushToken\[.+\]$'),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  platform     text not null check (platform in ('ios', 'android')),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists push_tokens_user_idx on public.push_tokens (user_id);

create table if not exists public.overdue_notifications (
  schedule_id     uuid not null references public.cleaning_schedules(id) on delete cascade,
  occurrence_date date not null,                        -- local day (APP_TIMEZONE) the window STARTED on
  user_id         uuid not null references public.profiles(id) on delete cascade,
  tokens_sent     integer not null default 0,
  created_at      timestamptz not null default now(),
  primary key (schedule_id, occurrence_date)            -- the dedupe: a second insert is a no-op
);

alter table public.push_tokens            enable row level security;
alter table public.overdue_notifications  enable row level security;

drop policy if exists push_tokens_own_select on public.push_tokens;
create policy push_tokens_own_select on public.push_tokens for select to authenticated using (user_id = auth.uid());
drop policy if exists push_tokens_own_delete on public.push_tokens;
create policy push_tokens_own_delete on public.push_tokens for delete to authenticated using (user_id = auth.uid());

drop policy if exists overdue_notifications_admin_select on public.overdue_notifications;
create policy overdue_notifications_admin_select on public.overdue_notifications for select to authenticated using (public.is_admin());

-- grants (new Supabase projects do not auto-grant API roles - see 0002)
grant select, delete on public.push_tokens           to authenticated;
grant select         on public.overdue_notifications to authenticated;
grant select, insert, update, delete on public.push_tokens, public.overdue_notifications to service_role;
