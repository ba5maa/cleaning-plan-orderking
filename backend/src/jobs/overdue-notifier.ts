import { config } from '../config.js';
import { messageFor, interpretTickets, newlyOverdue, type ExpoTicket, type PushMessage } from '../lib/push.js';
import { admin, unwrap } from '../lib/supabase.js';
import { loadTodayFor } from '../services/occurrences.js';

/** Sends a batch to Expo's push service. Throws when the request itself failed (nothing was delivered). */
export type PushSender = (messages: PushMessage[]) => Promise<ExpoTicket[]>;

export const sendViaExpo: PushSender = async (messages) => {
  const res = await fetch(config.EXPO_PUSH_URL, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(messages),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Expo push service answered ${res.status}`);
  const json = (await res.json()) as { data?: ExpoTicket[] };
  if (!Array.isArray(json.data)) throw new Error('Expo push service returned an unexpected body');
  return json.data;
};

let missingMigration = false;
const mentionsPushTables = (text: string): boolean => /push_tokens|overdue_notifications/.test(text) && /(does not exist|schema cache|42P01|PGRST205|permission denied|42501)/.test(text);

export interface RunOptions {
  nowMs?: number;
  lookbackMs?: number;
  sender?: PushSender;
  /** restrict to these assigned users (tests) */
  userIds?: string[];
  log?: { info: (o: unknown, m?: string) => void; error: (o: unknown, m?: string) => void };
}

export interface RunResult {
  candidates: number;
  notified: number; // occurrences that got a push this run
  messages: number;
  skippedNoToken: number;
  failed: number;
}

/**
 * Finds newly overdue occurrences and sends ONE push per occurrence to the assigned staff member's phone(s).
 *
 * Exactly-once: before sending we claim the occurrence by inserting into overdue_notifications
 * (primary key schedule_id + occurrence_date, ON CONFLICT DO NOTHING). Only the run that inserted the row sends.
 * If the push request itself fails (Expo down, timeout) NOTHING was delivered, so the claim is released and the
 * next minute retries - until the lookback window passes. Per-token errors are logged; dead tokens are removed.
 * Never throws: a failing minute must not take the API down.
 */
export async function runOverdueNotifier(opts: RunOptions = {}): Promise<RunResult> {
  const now = opts.nowMs ?? Date.now();
  const sender = opts.sender ?? sendViaExpo;
  const log = opts.log;
  const result: RunResult = { candidates: 0, notified: 0, messages: 0, skippedNoToken: 0, failed: 0 };
  if (missingMigration) return result;
  try {
    let overdue = newlyOverdue(await loadTodayFor(null, now), now, opts.lookbackMs ?? config.PUSH_LOOKBACK_MINUTES * 60_000);
    if (opts.userIds) overdue = overdue.filter((o) => opts.userIds!.includes(o.schedule.assigned_to));
    result.candidates = overdue.length;
    if (overdue.length === 0) return result;

    const userIds = [...new Set(overdue.map((o) => o.schedule.assigned_to))];
    const tokenRows = unwrap(await admin.from('push_tokens').select('token,user_id').in('user_id', userIds).overrideTypes<{ token: string; user_id: string }[], { merge: false }>(), 'push tokens');
    const tokensByUser = new Map<string, string[]>();
    for (const t of tokenRows) tokensByUser.set(t.user_id, [...(tokensByUser.get(t.user_id) ?? []), t.token]);

    for (const o of overdue) {
      const userId = o.schedule.assigned_to;
      const tokens = tokensByUser.get(userId) ?? [];
      if (tokens.length === 0) { result.skippedNoToken++; continue; } // no claim: a token registered later still gets it (within the lookback)

      const claim = await admin.from('overdue_notifications')
        .upsert({ schedule_id: o.schedule.id, occurrence_date: o.localDate, user_id: userId, tokens_sent: tokens.length }, { onConflict: 'schedule_id,occurrence_date', ignoreDuplicates: true })
        .select('schedule_id');
      if (claim.error && mentionsPushTables(claim.error.message)) { missingMigration = true; log?.error({}, 'overdue push DISABLED: run supabase/migrations/0004_push_notifications.sql, then restart the API'); return result; }
      if (claim.error) { result.failed++; log?.error({ err: claim.error.message }, 'overdue push: could not claim occurrence'); continue; }
      if ((claim.data ?? []).length === 0) continue; // already notified (this process or another)

      const messages = tokens.map((t) => messageFor(o, t));
      try {
        const outcome = interpretTickets(messages, await sender(messages));
        result.notified++;
        result.messages += outcome.delivered;
        for (const e of outcome.errors) log?.error({ occurrence: `${o.schedule.id}:${o.localDate}`, error: e }, 'overdue push: delivery problem');
        if (outcome.deadTokens.length) await admin.from('push_tokens').delete().in('token', outcome.deadTokens);
      } catch (e) {
        // the request failed: nothing was delivered. Release the claim so the next run retries.
        result.failed++;
        log?.error({ err: e instanceof Error ? e.message : String(e), occurrence: `${o.schedule.id}:${o.localDate}` }, 'overdue push: send failed, will retry');
        await admin.from('overdue_notifications').delete().eq('schedule_id', o.schedule.id).eq('occurrence_date', o.localDate);
      }
    }
  } catch (e) {
    const detail = `${(e as { cause?: unknown }).cause ?? ''} ${e instanceof Error ? e.message : String(e)}`;
    if (mentionsPushTables(detail)) {
      missingMigration = true;
      log?.error({}, 'overdue push DISABLED: run supabase/migrations/0004_push_notifications.sql, then restart the API');
      return result;
    }
    result.failed++;
    log?.error({ err: detail.trim() }, 'overdue push: run failed');
  }
  if (result.notified > 0) log?.info(result, 'overdue push: sent');
  return result;
}

/** Starts the once-a-minute loop (called by server.ts only, never by tests). Overlapping runs are skipped. */
export function startOverdueNotifier(log: NonNullable<RunOptions['log']>): () => void {
  let running = false;
  const tick = (): void => {
    if (running) return;
    running = true;
    void runOverdueNotifier({ log }).finally(() => { running = false; });
  };
  const timer = setInterval(tick, 60_000);
  timer.unref();
  setTimeout(tick, 5_000).unref(); // first look shortly after boot
  return () => clearInterval(timer);
}
