import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY;
if (!url || !anon) throw new Error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (see .env.example)');

/**
 * Public (anon) key only. detectSessionInUrl is OFF on purpose: the /reset-password page
 * receives a recovery token in the URL fragment and must NOT silently turn it into a logged-in
 * session (it could belong to a non-admin account). That page handles the token itself.
 */
export const supabase = createClient(url, anon, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});
