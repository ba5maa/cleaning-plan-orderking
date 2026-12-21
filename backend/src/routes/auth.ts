import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { config } from '../config.js';
import { audit } from '../lib/audit.js';
import { HttpError } from '../lib/errors.js';
import { email, password, personName } from '../lib/schemas.js';
import { admin, anonClient, unwrap } from '../lib/supabase.js';
import { anyUser, currentUser, ensureProfile } from '../plugins/auth.js';

const authLimit = { rateLimit: { max: config.AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } };

async function sessionFor(emailAddr: string, pass: string) {
  const { data, error } = await anonClient().auth.signInWithPassword({ email: emailAddr, password: pass });
  if (error || !data.session || !data.user) throw new HttpError(401, 'Invalid email or password', 'invalid_credentials');
  const profile = await ensureProfile(data.user.id, data.user.email ?? emailAddr, data.user.user_metadata?.name as string | undefined);
  return {
    access_token: data.session.access_token,
    expires_at: data.session.expires_at ?? Math.floor(Date.now() / 1000) + data.session.expires_in,
    expires_in: data.session.expires_in,
    user: { id: profile.id, email: profile.email ?? emailAddr, name: profile.name, role: profile.role },
  };
}

/**
 * Supabase records HOW a session was obtained in the JWT `amr` claim. A session created by
 * the emailed recovery link has method "recovery" or "otp" (what GoTrue emits today) and
 * never "password"; a normal login always has "password". We accept only fresh
 * (<= 1 hour) email-link sessions, so an ordinary access token cannot reset a password.
 */
export function isRecoveryToken(jwt: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8')) as {
      amr?: { method?: string; timestamp?: number }[];
    };
    const amr = Array.isArray(payload.amr) ? payload.amr : [];
    const methods = amr.map((a) => a.method);
    if (methods.includes('password') || methods.includes('oauth') || methods.includes('totp')) return false;
    const viaLink = amr.find((a) => a.method === 'recovery' || a.method === 'otp');
    if (!viaLink) return false;
    return typeof viaLink.timestamp !== 'number' || nowSec - viaLink.timestamp <= 3600;
  } catch {
    return false;
  }
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post('/auth/register', { config: authLimit, schema: { body: z.object({ name: personName, email, password }) } }, async (req, reply) => {
    const { name, email: addr, password: pass } = req.body;
    // email_confirm: true keeps the demo flow usable without an SMTP round-trip.
    const { data, error } = await admin.auth.admin.createUser({ email: addr, password: pass, email_confirm: true, user_metadata: { name } });
    if (error || !data.user) {
      if (error && /already|registered|exists/i.test(error.message)) throw new HttpError(409, 'An account with this email already exists', 'email_taken');
      throw new HttpError(400, error?.message ?? 'Could not create account', 'register_failed');
    }
    await ensureProfile(data.user.id, addr, name);
    return reply.code(201).send(await sessionFor(addr, pass));
  });

  r.post('/auth/login', { config: authLimit, schema: { body: z.object({ email, password: z.string().min(1).max(200) }) } }, async (req) =>
    sessionFor(req.body.email, req.body.password),
  );

  // Always answers 200 so the endpoint cannot be used to discover which emails exist.
  r.post('/auth/forgot-password', { config: authLimit, schema: { body: z.object({ email }) } }, async (req) => {
    const { error } = await anonClient().auth.resetPasswordForEmail(req.body.email, { redirectTo: config.PASSWORD_RESET_REDIRECT_URL });
    if (error) req.log.warn({ msg: error.message }, 'resetPasswordForEmail failed');
    return { message: 'If an account exists for that email, a reset link has been sent.' };
  });

  // Accepts ONLY a recovery token (from the emailed link) - a normal login token is refused.
  r.post(
    '/auth/reset-password',
    { config: authLimit, schema: { body: z.object({ access_token: z.string().min(20).max(4000), password }) } },
    async (req) => {
      const { access_token, password: pass } = req.body;
      const { data, error } = await admin.auth.getUser(access_token);
      if (error || !data.user || !isRecoveryToken(access_token)) {
        throw new HttpError(400, 'This reset link is invalid or has expired. Request a new one.', 'invalid_recovery_token');
      }
      const { error: upd } = await admin.auth.admin.updateUserById(data.user.id, { password: pass });
      if (upd) throw new HttpError(400, upd.message, 'reset_failed');
      await audit('auth.password_reset', data.user.id, {});
      return { message: 'Password updated. You can now sign in.' };
    },
  );

  r.get('/auth/me', { onRequest: anyUser }, async (req) => ({ user: currentUser(req) }));

  r.patch('/auth/me', { onRequest: anyUser, schema: { body: z.object({ name: personName }) } }, async (req) => {
    const user = currentUser(req);
    unwrap(await admin.from('profiles').update({ name: req.body.name }).eq('id', user.id), 'profile update');
    return { user: { ...user, name: req.body.name } };
  });

  // A wrong CURRENT password is a 400, not 401: a 401 would make the app log the user out.
  r.post(
    '/auth/change-password',
    { onRequest: anyUser, config: authLimit, schema: { body: z.object({ current_password: z.string().min(1).max(200), new_password: password }) } },
    async (req) => {
      const user = currentUser(req);
      const { error } = await anonClient().auth.signInWithPassword({ email: user.email, password: req.body.current_password });
      if (error) throw new HttpError(400, 'Current password is incorrect', 'wrong_current_password');
      if (req.body.current_password === req.body.new_password) throw new HttpError(400, 'New password must differ from the current one', 'same_password');
      const { error: upd } = await admin.auth.admin.updateUserById(user.id, { password: req.body.new_password });
      if (upd) throw new HttpError(400, upd.message, 'change_failed');
      await audit('auth.password_changed', user.id, {});
      return { message: 'Password changed' };
    },
  );
}
