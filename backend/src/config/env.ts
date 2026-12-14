import 'dotenv/config';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  // On Vercel only /tmp is writable (and it is ephemeral), and request bodies are
  // capped at 4.5 MB, so use safe defaults there.
  STORAGE_DIR: z.string().default(process.env.VERCEL ? '/tmp/storage' : './storage'),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(50).default(process.env.VERCEL ? 4 : 10),
  PAYMENT_MODE: z.enum(['simulated']).default('simulated'),
  PAYMENT_WEBHOOK_SECRET: z.string().min(16, 'PAYMENT_WEBHOOK_SECRET must be at least 16 characters'),
  ASSESSMENT_FEE_MINOR: z.coerce.number().int().positive().default(5000),
  ASSESSMENT_FEE_CURRENCY: z.string().length(3).toUpperCase().default('USD'),
  PATHWAY_STALE_DAYS: z.coerce.number().int().positive().default(180),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  // Print names only — never values (they may be secrets).
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) console.error(`  ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === 'production';
