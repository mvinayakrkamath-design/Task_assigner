import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';
import { z } from 'zod';

loadEnv({ path: [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')] });

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  COLLAB_HOST: z.string().default('0.0.0.0'),
  COLLAB_PORT: z.coerce.number().int().positive().default(4001),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  /** Max characters per collaboratively edited file. */
  COLLAB_MAX_FILE_CHARS: z.coerce.number().int().positive().default(500_000),
});

const parsed = Env.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid collab configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = parsed.data;
