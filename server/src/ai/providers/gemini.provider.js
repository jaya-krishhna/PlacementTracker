// The ONLY file that imports the Gemini SDK. Handles one API call and JSON
// output; knows nothing about emails or applications.
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { AiError } from './errors.js';
import { parseAndValidate } from './validateOutput.js';

// JSON Schema keywords Gemini's responseJsonSchema accepts.
const ALLOWED_KEYS = new Set([
  'type', 'format', 'title', 'description', 'enum', 'items', 'prefixItems', 'minItems', 'maxItems',
  'minimum', 'maximum', 'anyOf', 'oneOf', 'properties', 'additionalProperties', 'required', 'propertyOrdering',
]);

/**
 * Pure: converts a Zod schema into the JSON Schema subset Gemini supports.
 * `type: ["string","null"]` becomes anyOf; unsupported keywords (maxLength,
 * pattern, $schema...) are dropped. Zod still enforces them on the response.
 */
export function toGeminiSchema(zodSchema) {
  const clean = (node) => {
    if (Array.isArray(node)) return node.map(clean);
    if (!node || typeof node !== 'object') return node;
    const out = {};
    for (const [key, value] of Object.entries(node)) {
      if (!ALLOWED_KEYS.has(key)) continue;
      if (key === 'properties') {
        out.properties = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v)]));
      } else {
        out[key] = clean(value);
      }
    }
    if (Array.isArray(out.type)) {
      const { type, ...rest } = out;
      return { anyOf: type.map((t) => ({ ...rest, type: t })) };
    }
    return out;
  };
  return clean(z.toJSONSchema(zodSchema, { target: 'draft-7' }));
}

/** Pure: maps an SDK/network error to an AiError. Exported for tests. */
export function mapGeminiError(err) {
  const status = Number(err?.status ?? err?.code);
  if (status === 429) {
    const m = /retry in ([\d.]+)s|"retryDelay":\s*"(\d+)s"/i.exec(String(err?.message ?? ''));
    const seconds = m ? Number(m[1] ?? m[2]) : undefined;
    return new AiError('rate_limited', 'AI provider rate limit reached', {
      status,
      ...(seconds ? { retryAfterMs: Math.ceil(seconds * 1000) } : {}),
    });
  }
  if (status === 401 || status === 403) return new AiError('config', 'AI provider rejected the API key', { status });
  if (status === 404) return new AiError('config', 'AI model not found; check the model name in .env', { status });
  if (status === 408 || status >= 500) return new AiError('unavailable', 'AI provider unavailable', { status });
  if (status >= 400) return new AiError('request', `AI provider rejected the request (HTTP ${status})`, { status });
  if (err?.name === 'AbortError' || /timeout|timed out/i.test(String(err?.message ?? ''))) {
    return new AiError('unavailable', 'AI request timed out');
  }
  return new AiError('unavailable', 'AI provider could not be reached');
}

export class GeminiProvider {
  constructor({ apiKey, model, timeoutMs }) {
    if (!apiKey || !model) throw new Error('GeminiProvider needs apiKey and model');
    this.name = 'gemini';
    this.model = model;
    this.client = new GoogleGenAI({
      apiKey,
      // No SDK-level retries: the fallback chain decides when to retry or switch.
      httpOptions: { timeout: timeoutMs, retryOptions: { attempts: 1 } },
    });
  }

  /** extract({ system, user, schema }) -> { data, provider, model } */
  async extract({ system, user, schema }) {
    let response;
    try {
      response = await this.client.models.generateContent({
        model: this.model,
        contents: [{ role: 'user', parts: [{ text: user }] }],
        config: {
          systemInstruction: system,
          temperature: 0,
          responseMimeType: 'application/json',
          responseJsonSchema: toGeminiSchema(schema),
        },
      });
    } catch (err) {
      throw mapGeminiError(err);
    }
    const data = parseAndValidate(response?.text, schema);
    return { data, provider: this.name, model: this.model };
  }
}