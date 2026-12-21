// Builds the provider chain from ai.config. Fails fast with a clear message
// when the primary model or key is missing.
import { aiConfig } from './ai.config.js';
import { GeminiProvider } from './providers/gemini.provider.js';
import { FakeProvider } from './providers/fake.provider.js';
import { FallbackProvider } from './providers/fallback.provider.js';

export function buildProvider(config = aiConfig) {
  const options = {
    invalidOutputAttempts: config.invalidOutputAttempts,
    rateLimitCooldownMs: config.rateLimitCooldownMs,
  };

  if (config.provider === 'fake') {
    return new FallbackProvider([new FakeProvider()], options);
  }

  const missing = [];
  if (!config.primary.model) missing.push('AI_PRIMARY_MODEL');
  if (!config.primary.apiKey) missing.push('AI_PRIMARY_API_KEY');
  if (missing.length) {
    throw new Error(`AI is not configured: set ${missing.join(' and ')} in .env (or AI_PROVIDER=fake for offline use)`);
  }
  if (config.fallback && !config.fallback.apiKey) {
    throw new Error('AI_FALLBACK_MODEL is set but no API key is available for it');
  }

  const providers = [new GeminiProvider({ ...config.primary, timeoutMs: config.timeoutMs })];
  if (config.fallback) providers.push(new GeminiProvider({ ...config.fallback, timeoutMs: config.timeoutMs }));
  return new FallbackProvider(providers, options);
}

let instance = null;

/** The process-wide provider chain (built on first use). */
export function getAiProvider() {
  instance ??= buildProvider();
  return instance;
}

/** Tests only: replace the chain. */
export function setAiProviderForTests(provider) {
  instance = provider;
}