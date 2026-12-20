import { describe, it, expect } from 'vitest';
import { parseEnv } from '../../src/config/env.js';

const valid = {
  APP_BASE_URL: 'http://localhost:3000',
  MONGODB_URI: 'mongodb://u:p@127.0.0.1:27017/db?authSource=db',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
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
});
