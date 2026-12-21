import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config } from '../config.js';
import { HttpError } from './errors.js';

const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;

/** Service-role client: bypasses RLS. Lives ONLY in the backend. */
export const admin: SupabaseClient = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, opts);

/** Fresh anon client per call (sign-in / reset emails keep state inside the client instance). */
export function anonClient(): SupabaseClient {
  return createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, opts);
}

interface DbResult<T> {
  data: T | null;
  error: { message: string; code?: string } | null;
}

/** Unwrap a Supabase result; DB errors become 500s (details are logged, never leaked). */
export function unwrap<T>(res: DbResult<T>, what: string): T {
  if (res.error) {
    const e = new HttpError(500, 'Database error', 'db_error');
    (e as HttpError & { cause?: unknown }).cause = `${what}: ${res.error.code ?? ''} ${res.error.message}`;
    throw e;
  }
  return res.data as T;
}

/** Page through a PostgREST query (default cap is 1000 rows per request). */
export async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<DbResult<T[]>>,
  what: string,
  pageSize = 1000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const rows = unwrap(await build(from, from + pageSize - 1), what);
    out.push(...rows);
    if (rows.length < pageSize) return out;
  }
}
