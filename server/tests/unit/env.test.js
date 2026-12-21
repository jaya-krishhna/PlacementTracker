import { describe, it, expect } from 'vitest';
import { parseEnv } from '../../src/config/env.js';

const valid = {
  APP_BASE_URL: 'http://localhost:3000',
  MONGODB_URI: 'mongodb://u:p@127.0.0.1:27017/db?authSource=db',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
  GOOGLE_CLIENT_ID: 'id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:8080/api/gmail/callback',
  TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
};

describe('parseEnv', () => {
  it('accepts a valid config and applies defaults', () => {
    const r = parseEnv(valid);
    expect(r.ok).toBe(true);
    expect(r.env.PORT).toBe(8080);
    expect(r.env.NODE_ENV).toBe('development');
  });

  it('rejects a missing required value and reports only the name', () => {
    const { MONGODB_URI, ...rest } = valid;
    const r = parseEnv(rest);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/MONGODB_URI/);
  });

  it('rejects identical access and refresh secrets', () => {
    const r = parseEnv({ ...valid, JWT_REFRESH_SECRET: valid.JWT_ACCESS_SECRET });
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/JWT_REFRESH_SECRET/);
  });

  it('rejects short secrets and a non-mongo URI', () => {
    const r = parseEnv({ ...valid, JWT_ACCESS_SECRET: 'short', MONGODB_URI: 'postgres://x' });
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/JWT_ACCESS_SECRET/);
    expect(r.errors.join('\n')).toMatch(/MONGODB_URI/);
    // values are never echoed
    expect(r.errors.join('\n')).not.toMatch(/postgres/);
  });

  it('rejects a redirect URI with a trailing slash', () => {
    const r = parseEnv({ ...valid, GOOGLE_REDIRECT_URI: 'http://localhost:8080/api/gmail/callback/' });
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/GOOGLE_REDIRECT_URI/);
  });

  it('requires TOKEN_ENCRYPTION_KEY to be exactly 32 bytes of base64', () => {
    for (const bad of [Buffer.alloc(16).toString('base64'), 'not-base64!', 'a'.repeat(44)]) {
      const r = parseEnv({ ...valid, TOKEN_ENCRYPTION_KEY: bad });
      expect(r.ok, bad).toBe(false);
      expect(r.errors.join('\n')).toMatch(/TOKEN_ENCRYPTION_KEY/);
    }
  });

  it('rejects an invalid time zone', () => {
    const r = parseEnv({ ...valid, DEFAULT_TIMEZONE: 'Mars/Olympus' });
    expect(r.ok).toBe(false);
  });

  it('accepts MongoDB credentials given separately, but only as a pair', () => {
    expect(parseEnv({ ...valid, MONGODB_URI: 'mongodb://mongo:27017/db', MONGODB_USERNAME: 'pt_app', MONGODB_PASSWORD: 'p@ss:w/rd#1%' }).ok).toBe(true);
    const half = parseEnv({ ...valid, MONGODB_USERNAME: 'pt_app' });
    expect(half.ok).toBe(false);
    expect(half.errors.join('\n')).toMatch(/MONGODB_PASSWORD/);
  });
});