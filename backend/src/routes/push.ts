import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { admin, unwrap } from '../lib/supabase.js';
import { anyUser, currentUser } from '../plugins/auth.js';

const token = z.string().trim().max(200).regex(/^(Expo|Exponent)PushToken\[.+\]$/, 'Not an Expo push token');

/** A phone registers/removes its Expo push token. A token belongs to one user: re-registering moves it (shared phone). */
export async function pushRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post('/push/register', { onRequest: anyUser, schema: { body: z.object({ token, platform: z.enum(['ios', 'android']) }) } }, async (req, reply) => {
    const user = currentUser(req);
    unwrap(await admin.from('push_tokens').upsert({ token: req.body.token, user_id: user.id, platform: req.body.platform, last_seen_at: new Date().toISOString() }, { onConflict: 'token' }), 'push token upsert');
    return reply.code(201).send({ registered: true });
  });

  r.delete('/push/register', { onRequest: anyUser, schema: { body: z.object({ token }) } }, async (req) => {
    const user = currentUser(req);
    unwrap(await admin.from('push_tokens').delete().eq('token', req.body.token).eq('user_id', user.id), 'push token delete');
    return { removed: true };
  });
}
