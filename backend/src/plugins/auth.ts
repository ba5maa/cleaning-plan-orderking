import type { FastifyRequest } from 'fastify';
import { HttpError } from '../lib/errors.js';
import { admin, unwrap } from '../lib/supabase.js';
import type { AuthUser, ProfileRow } from '../types.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

/**
 * Fallback for the signup trigger (e.g. users created before the migration ran).
 * Always creates the LOWEST role; role is never taken from client input.
 */
export async function ensureProfile(userId: string, email: string | null, name?: string): Promise<ProfileRow> {
  const found = unwrap(await admin.from('profiles').select('id,email,name,role').eq('id', userId).maybeSingle<ProfileRow>(), 'profile lookup');
  if (found) return found;
  const fallbackName = (name?.trim() || email?.split('@')[0] || 'User').slice(0, 100);
  unwrap(
    await admin.from('profiles').upsert({ id: userId, email, name: fallbackName, role: 'staff' }, { onConflict: 'id', ignoreDuplicates: true }),
    'profile upsert',
  );
  return unwrap(await admin.from('profiles').select('id,email,name,role').eq('id', userId).single<ProfileRow>(), 'profile reload');
}

export function bearerToken(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (!h) return null;
  const [scheme, token] = h.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

/** Verifies the token with Supabase (auth.getUser) - no local JWT secret. Runs in onRequest. */
export async function authenticate(req: FastifyRequest): Promise<void> {
  const token = bearerToken(req);
  if (!token) throw new HttpError(401, 'Missing bearer token', 'unauthorized');
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'Invalid or expired token', 'unauthorized');
  const profile = await ensureProfile(data.user.id, data.user.email ?? null, data.user.user_metadata?.name as string | undefined);
  req.user = { id: profile.id, email: profile.email ?? data.user.email ?? '', name: profile.name, role: profile.role };
}

/** Admin guard. Registered in onRequest AFTER authenticate, so it runs BEFORE body validation. */
export async function requireAdmin(req: FastifyRequest): Promise<void> {
  if (req.user?.role !== 'admin') throw new HttpError(403, 'Admin access required', 'forbidden');
}

export function currentUser(req: FastifyRequest): AuthUser {
  if (!req.user) throw new HttpError(401, 'Not authenticated', 'unauthorized');
  return req.user;
}

export const adminOnly = [authenticate, requireAdmin];
export const anyUser = [authenticate];
