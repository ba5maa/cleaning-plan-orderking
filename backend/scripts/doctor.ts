/* npm run doctor - checks the Supabase connection and that every table / function / bucket is reachable. */
import { config } from '../src/config.js';
import { admin } from '../src/lib/supabase.js';

let failed = 0;
const ok = (m: string): void => console.log(`  ok   ${m}`);
const bad = (m: string, hint?: string): void => {
  failed++;
  console.log(`  FAIL ${m}${hint ? `\n       -> ${hint}` : ''}`);
};

console.log(`OrderKing doctor  (timezone ${config.APP_TIMEZONE}, env ${config.NODE_ENV})`);

for (const table of ['profiles', 'rooms', 'cleaning_schedules', 'scans', 'audit_log', 'app_config']) {
  const { error } = await admin.from(table).select('*').limit(1);
  if (!error) ok(`table ${table}`);
  else if (error.code === '42501') bad(`table ${table}: permission denied (42501)`, 'run supabase/migrations/0002_grants.sql');
  else if (error.code === '42P01' || error.code === 'PGRST205') bad(`table ${table}: missing`, 'run supabase/migrations/0001_schema.sql');
  else bad(`table ${table}: ${error.code} ${error.message}`);
}

// optional (push bonus): a missing 0004 is a note, not a failure
for (const table of ['push_tokens', 'overdue_notifications']) {
  const { error } = await admin.from(table).select('*').limit(1);
  if (!error) ok(`table ${table} (push bonus)`);
  else console.log(`  note ${table}: not available (${error.code}) - optional, run supabase/migrations/0004_push_notifications.sql for overdue push`);
}

{
  const { data, error } = await admin.rpc('verify_audit_chain');
  if (error) bad(`function verify_audit_chain: ${error.code} ${error.message}`, 'run 0001 then 0002');
  else ok(`audit chain ${(data as { valid: boolean; checked: number }).valid ? 'valid' : 'BROKEN'} (${(data as { checked: number }).checked} entries)`);
}

for (const bucket of ['scan-photos', 'exports']) {
  const { data, error } = await admin.storage.getBucket(bucket);
  if (error || !data) bad(`storage bucket ${bucket}: missing`, 'run supabase/migrations/0001_schema.sql');
  else if (data.public) bad(`storage bucket ${bucket} is PUBLIC`, 'it must be private');
  else ok(`storage bucket ${bucket} (private)`);
}

{
  const { error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
  if (error) bad(`auth admin API: ${error.message}`, 'check SUPABASE_SERVICE_ROLE_KEY');
  else ok('auth admin API');
}

console.log(failed ? `\n${failed} problem(s) found.` : '\nAll good.');
process.exit(failed ? 1 : 0);
