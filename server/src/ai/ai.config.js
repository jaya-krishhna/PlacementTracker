// ALL AI configuration lives here: which provider, model names, API keys,
// timeouts, limits and the prompt version. Nothing else reads AI_* variables,
// so changing a model never touches application logic.
import { z } from 'zod';

// Treat `AI_FALLBACK_MODEL=` (empty) in .env as "not set".
const optionalText = z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().min(1).optional());

const schema = z.object({
  AI_PROVIDER: z.enum(['gemini', 'fake']).default('gemini'),
  AI_PRIMARY_MODEL: optionalText,
  AI_PRIMARY_API_KEY: optionalText,
  AI_FALLBACK_MODEL: optionalText,
  AI_FALLBACK_API_KEY: optionalText, // falls back to the primary key when empty
  AI_MAX_BODY_CHARS: z.coerce.number().int().min(500).max(50_000).default(6000),
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),
  DEFAULT_TIMEZONE: z.string().default('Asia/Kolkata'),
});

/** Pure parser, exported for tests. */
export function parseAiConfig(source) {
  const result = schema.safeParse(source);
  if (!result.success) {
    return { ok: false, errors: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) };
  }
  const e = result.data;
  return {
    ok: true,
    config: Object.freeze({
      provider: e.AI_PROVIDER,
      primary: { model: e.AI_PRIMARY_MODEL ?? null, apiKey: e.AI_PRIMARY_API_KEY ?? null },
      fallback: e.AI_FALLBACK_MODEL
        ? { model: e.AI_FALLBACK_MODEL, apiKey: e.AI_FALLBACK_API_KEY ?? e.AI_PRIMARY_API_KEY ?? null }
        : null,
      maxBodyChars: e.AI_MAX_BODY_CHARS,
      timeoutMs: e.AI_TIMEOUT_MS,
      timeZone: e.DEFAULT_TIMEZONE,
      // Bump when the prompt or schema changes; stored with every extraction.
      promptVersion: 'extract-v1',
      // A provider's output may fail validation this many times before switching.
      invalidOutputAttempts: 2,
      // After a 429, skip that provider for this long (unless the API says otherwise).
      rateLimitCooldownMs: 60_000,
    }),
  };
}

const parsed = parseAiConfig(process.env);
if (!parsed.ok) {
  console.error('Invalid AI configuration. The server will not start:');
  for (const line of parsed.errors) console.error(`  - ${line}`);
  process.exit(1);
}

export const aiConfig = parsed.config;