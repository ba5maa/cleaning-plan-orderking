import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors, serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { config } from './config.js';
import { HttpError, errorBody } from './lib/errors.js';
import { authRoutes } from './routes/auth.js';
import { detailRoutes } from './routes/details.js';
import { pushRoutes } from './routes/push.js';
import { reportRoutes } from './routes/reports.js';
import { roomRoutes } from './routes/rooms.js';
import { scanRoutes } from './routes/scans.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: 'info', redact: ['req.headers.authorization'] },
    bodyLimit: 1024 * 1024,
    trustProxy: false,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest('user', null);

  await app.register(helmet, { crossOriginResourcePolicy: { policy: 'cross-origin' } });
  await app.register(cors, {
    origin: config.CORS_ORIGINS,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    maxAge: 600,
  });
  await app.register(rateLimit, { max: config.RATE_LIMIT_MAX, timeWindow: '1 minute' });
  await app.register(multipart, { limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 5 } });

  // One error shape everywhere: { statusCode, error, message }
  app.setErrorHandler((err: FastifyError | HttpError, req, reply) => {
    if (err instanceof HttpError) {
      if (err.statusCode >= 500) req.log.error({ err, cause: (err as { cause?: unknown }).cause }, err.message);
      return reply.code(err.statusCode).send(errorBody(err.statusCode, err.message, err.code));
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      const message = err.validation.map((v) => `${v.instancePath.replace(/^\//, '').replace(/\//g, '.') || 'request'}: ${v.message}`).join('; ');
      return reply.code(400).send(errorBody(400, message, 'validation_error'));
    }
    const status = typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    if (status >= 500) {
      req.log.error({ err }, 'unhandled error');
      return reply.code(500).send(errorBody(500, 'Internal server error'));
    }
    return reply.code(status).send(errorBody(status, status === 429 ? 'Too many requests, slow down' : err.message, status === 429 ? 'rate_limited' : err.code));
  });
  app.setNotFoundHandler((req, reply) => reply.code(404).send(errorBody(404, `Route ${req.method} ${req.url.split('?')[0]} not found`, 'not_found')));

  app.get('/health', async () => ({ status: 'ok', timezone: config.APP_TIMEZONE, time: new Date().toISOString() }));

  await app.register(authRoutes);
  await app.register(roomRoutes);
  await app.register(scanRoutes);
  await app.register(reportRoutes);
  await app.register(detailRoutes);
  await app.register(pushRoutes);
  return app;
}
