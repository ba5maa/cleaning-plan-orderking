-- 0003: Supabase enables pg_safeupdate, which rejects DELETE without a WHERE clause
-- ("21000 DELETE requires a WHERE clause"). Same function as in 0001, with explicit
-- `where true`. Safe to run on a database that already ran the original 0001
-- (CREATE OR REPLACE keeps the grants from 0002). Fresh installs: 0001 already contains it.
create or replace function public.reset_demo_data() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_demo_reset_enabled();

  alter table public.audit_log disable trigger user;
  delete from public.audit_log where true;
  alter table public.audit_log enable trigger user;
  alter table public.audit_log alter column id restart with 1;

  delete from public.scans where true;
  delete from public.cleaning_schedules where true;
  delete from public.rooms where true;
end $$;

revoke execute on function public.reset_demo_data() from public, anon, authenticated;
grant execute on function public.reset_demo_data() to service_role;
