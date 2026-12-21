// Wraps [primary, fallback]. Implements the same extract() interface.
// - A provider gets `invalidOutputAttempts` tries when its output fails validation.
// - It switches on 429, 5xx, timeouts, or repeated invalid output.
// - After a 429 the provider is skipped for a short cooldown (in memory).
// - If every provider is rate limited, it throws AiError('rate_limited') so the
//   caller can stop the run and leave the remaining emails queued.
import { AiError } from './errors.js';

export class FallbackProvider {
  constructor(providers, { invalidOutputAttempts = 2, rateLimitCooldownMs = 60_000, now = () => Date.now() } = {}) {
    if (!providers.length) throw new Error('FallbackProvider needs at least one provider');
    this.providers = providers;
    this.name = 'fallback';
    this.invalidOutputAttempts = invalidOutputAttempts;
    this.rateLimitCooldownMs = rateLimitCooldownMs;
    this.now = now;
    this.cooldownUntil = new Map();
  }

  resetCooldowns() {
    this.cooldownUntil.clear();
  }

  async extract(request) {
    let lastError = null;
    let allRateLimited = true;

    for (const provider of this.providers) {
      if ((this.cooldownUntil.get(provider) ?? 0) > this.now()) continue; // still cooling down

      for (let attempt = 1; attempt <= this.invalidOutputAttempts; attempt += 1) {
        try {
          return await provider.extract(request);
        } catch (err) {
          const aiErr = err instanceof AiError ? err : new AiError('unavailable', 'AI provider failed unexpectedly');
          lastError = aiErr;
          if (aiErr.kind === 'invalid_output' && attempt < this.invalidOutputAttempts) continue; // retry same provider
          if (aiErr.kind === 'rate_limited') {
            this.cooldownUntil.set(provider, this.now() + (aiErr.retryAfterMs ?? this.rateLimitCooldownMs));
          } else {
            allRateLimited = false;
          }
          break; // switch to the next provider
        }
      }
    }

    if (allRateLimited) throw new AiError('rate_limited', 'All AI providers are rate limited');
    throw lastError;
  }
}