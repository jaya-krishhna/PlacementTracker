// Reads and validates environment variables ONCE at start-up.
// If anything required is missing or invalid, the process exits with a clear
// message listing only the variable NAMES (never their values).
import { z } from 'zod';

function isValidTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    APP_BASE_URL: z.url({ protocol: /^https?$/ }),
    MONGODB_URI: z
      .string()
      .min(1)
      .refine((v) => v.startsWith('mongodb://') || v.startsWith('mongodb+srv://'), {
        message: 'must start with mongodb:// or mongodb+srv://',
      }),
    JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters'),
    JWT_REFRESH_SECRET: z.string().min(32, 'must be at least 32 characters'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    // Number of reverse-proxy hops to trust for req.ip (0 = none, local dev).
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    // IANA time zone used for date-only inputs ("2026-03-14" = midnight here).
    DEFAULT_TIMEZONE: z
      .string()
      .default('Asia/Kolkata')
      .refine(isValidTimeZone, { message: 'must be a valid IANA time zone, e.g. Asia/Kolkata' }),
  })
  .refine((e) => e.JWT_ACCESS_SECRET !== e.JWT_REFRESH_SECRET, {
    path: ['JWT_REFRESH_SECRET'],
    message: 'must be different from JWT_ACCESS_SECRET',
  });

/** Pure parser, exported for tests. Returns { ok, env } or { ok, errors }. */
export function parseEnv(source) {
  const result = envSchema.safeParse(source);
  if (result.success) return { ok: true, env: Object.freeze(result.data) };
  const errors = result.error.issues.map(
    (i) => `${i.path.join('.') || '(root)'}: ${i.message}`,
  );
  return { ok: false, errors };
}

const parsed = parseEnv(process.env);

if (!parsed.ok) {
  // Logger depends on env, so use console here. Names only, never values.
  console.error('Invalid environment configuration. The server will not start:');
  for (const line of parsed.errors) console.error(`  - ${line}`);
  process.exit(1);
}

export const env = parsed.env;
export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';