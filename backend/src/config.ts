import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const isValidTimezone = (tz: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const schema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
  APP_TIMEZONE: z.string().default('Africa/Cairo').refine(isValidTimezone, 'APP_TIMEZONE must be a valid IANA timezone'),
  PASSWORD_RESET_REDIRECT_URL: z.url().default('http://localhost:5173/reset-password'),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(300),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),
  SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(30).default(3600),
  EXPORT_URL_TTL_SECONDS: z.coerce.number().int().min(30).default(300),
  // overdue push job (runs inside the API process, once a minute)
  PUSH_JOB_ENABLED: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  PUSH_LOOKBACK_MINUTES: z.coerce.number().int().min(1).max(1440).default(120),
  EXPO_PUSH_URL: z.url().default('https://exp.host/--/api/v2/push/send'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const missing = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n  ');
  // Names and reasons only - never values.
  console.error(`Invalid environment configuration:\n  ${missing}\nSee backend/.env.example`);
  process.exit(1);
}

export const config = parsed.data;
export type Config = typeof config;
