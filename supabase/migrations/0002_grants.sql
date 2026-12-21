-- =============================================================================
-- 0002 grants. New Supabase projects do not auto-grant API roles on public tables
-- (error 42501 "permission denied for table ..."), so everything is explicit.
-- RLS (0001) still decides which ROWS authenticated users can see.
-- =============================================================================

grant usage on schema public to anon, authenticated, service_role;

-- Nothing for anon: every API call is authenticated.
revoke all on all tables    in schema public from anon;
revoke all on all functions in schema public from anon;

-- authenticated (dashboard talks to Supabase directly for login + realtime only)
grant select on public.profiles           to authenticated;
grant update (name) on public.profiles    to authenticated;   -- column level: role can never be updated
grant select on public.rooms              to authenticated;   -- RLS: admin only
grant select on public.cleaning_schedules to authenticated;   -- RLS: admin or assignee
grant select on public.scans              to authenticated;   -- RLS: owner or admin
grant select on public.audit_log          to authenticated;   -- RLS: admin only

-- service_role (backend + seed)
grant select, insert, update, delete on
  public.profiles, public.rooms, public.cleaning_schedules, public.scans to service_role;
grant select, update on public.app_config to service_role;

-- audit_log is append-only: no UPDATE / DELETE / TRUNCATE for anybody (the triggers in
-- 0001 enforce the same thing even for the table owner). Rows are written ONLY through
-- append_audit() / create_scan() / attach_scan_photo().
revoke all on public.audit_log from public, anon, authenticated, service_role;
grant select on public.audit_log to authenticated, service_role;

-- Functions: lock down, then open exactly what is needed.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.is_admin()      to authenticated;
grant execute on function public.request_role() to public;
grant execute on function
  public.append_audit(uuid, uuid, text, jsonb, timestamptz),
  public.create_scan(uuid, uuid, uuid, timestamptz, jsonb),
  public.attach_scan_photo(uuid, uuid, text, text, integer),
  public.verify_audit_chain(),
  public.audit_canonical(uuid, uuid, text, jsonb, timestamptz),
  public.audit_hash(text, text),
  public.reset_demo_data(),
  public.assert_demo_reset_enabled()
to service_role;

-- Future tables/functions created by later migrations stay private to service_role.
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public revoke execute on functions from public;
