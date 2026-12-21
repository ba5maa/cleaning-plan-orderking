import { admin, unwrap } from './supabase.js';

/** Append an audit-worthy event (hash chaining + locking happen inside Postgres). */
export async function audit(action: string, actorId: string | null, details: Record<string, unknown> = {}, scanId: string | null = null): Promise<void> {
  unwrap(
    await admin.rpc('append_audit', { p_scan_id: scanId, p_actor_id: actorId, p_action: action, p_details: details }),
    'append_audit',
  );
}
