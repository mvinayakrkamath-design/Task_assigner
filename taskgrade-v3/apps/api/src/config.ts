import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';
import { z } from 'zod';

// Load .env from the app folder or the monorepo root (first match wins).
loadEnv({ path: [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')] });

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_HOST: z.string().default('0.0.0.0'),
    API_PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
    APP_ORIGIN: z.string().url().default('http://localhost:5173'),
    TRUST_PROXY: bool.default('false'),
    COOKIE_SECURE: bool.default('false'),
    SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(240).default(30),
    SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(72).default(12),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    STORAGE_DIR: z.string().default('./storage'),
    MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(100).default(10),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (!env.COOKIE_SECURE) ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'must be true in production' });
      if (!env.APP_ORIGIN.startsWith('https://'))
        ctx.addIssue({ code: 'custom', path: ['APP_ORIGIN'], message: 'must be https in production' });
    }
  });

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  // Never print values – they may be secrets.
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const env = parsed.data;

export const config = {
  ...env,
  isProd: env.NODE_ENV === 'production',
  // __Host- prefix forces Secure, Path=/ and no Domain attribute (no subdomain leakage).
  sessionCookieName: env.COOKIE_SECURE ? '__Host-tg_sid' : 'tg_sid',
  sessionIdleSeconds: env.SESSION_IDLE_MINUTES * 60,
  sessionAbsoluteSeconds: env.SESSION_ABSOLUTE_HOURS * 3600,
  storageRoot: resolve(process.cwd(), env.STORAGE_DIR),
  maxUploadBytes: env.MAX_UPLOAD_MB * 1024 * 1024,
  maxFilesPerRequest: 5,
  maxFailedLogins: 5,
  lockoutMinutes: 15,
} as const;

export type AppConfig = typeof config;
