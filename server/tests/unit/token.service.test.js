import { describe, it, expect, afterEach, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { createHash } from 'node:crypto';
import { tokenService } from '../../src/modules/auth/token.service.js';

const userId = '6650f0c2a1b2c3d4e5f60718';

afterEach(() => vi.useRealTimers());

describe('access tokens', () => {
  it('issues a 15-minute token carrying sub and tokenVersion', () => {
    const { token, expiresIn } = tokenService.signAccessToken({ userId, tokenVersion: 3 });
    expect(expiresIn).toBe(900);
    const decoded = jwt.decode(token);
    expect(decoded.sub).toBe(userId);
    expect(decoded.tokenVersion).toBe(3);
    expect(decoded.exp - decoded.iat).toBe(900);
    expect(tokenService.verifyAccessToken(token)).toEqual({ userId, tokenVersion: 3 });
  });

  it('rejects an expired token with TOKEN_EXPIRED', () => {
    vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
    const { token } = tokenService.signAccessToken({ userId, tokenVersion: 0 });
    vi.setSystemTime(new Date('2026-01-01T00:16:00Z'));
    expect(() => tokenService.verifyAccessToken(token)).toThrowError(
      expect.objectContaining({ statusCode: 401, code: 'TOKEN_EXPIRED' }),
    );
  });

  it('rejects a tampered token, an alg=none token and a refresh token', () => {
    const { token } = tokenService.signAccessToken({ userId, tokenVersion: 0 });
    const [h, , s] = token.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({ sub: 'x', tokenVersion: 0 })).toString('base64url');
    expect(() => tokenService.verifyAccessToken(`${h}.${forgedPayload}.${s}`)).toThrowError(
      expect.objectContaining({ code: 'INVALID_TOKEN' }),
    );

    const none = jwt.sign({ sub: userId, tokenVersion: 0 }, '', { algorithm: 'none' });
    expect(() => tokenService.verifyAccessToken(none)).toThrowError(
      expect.objectContaining({ code: 'INVALID_TOKEN' }),
    );

    const refresh = tokenService.generateRefreshToken({ userId, familyId: 'fam-1' });
    expect(() => tokenService.verifyAccessToken(refresh.token)).toThrowError(
      expect.objectContaining({ code: 'INVALID_TOKEN' }),
    );
  });
});

describe('refresh tokens', () => {
  it('generates a unique 7-day token and returns its SHA-256 hash', () => {
    const a = tokenService.generateRefreshToken({ userId, familyId: 'fam-1' });
    const b = tokenService.generateRefreshToken({ userId, familyId: 'fam-1' });
    expect(a.token).not.toBe(b.token);
    expect(a.tokenHash).toBe(createHash('sha256').update(a.token).digest('hex'));
    expect(a.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    const ttlMs = a.expiresAt.getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(7 * 24 * 3600 * 1000 - 5000);
    expect(ttlMs).toBeLessThanOrEqual(7 * 24 * 3600 * 1000);
  });

  it('verifies a refresh token and returns userId and familyId', () => {
    const { token } = tokenService.generateRefreshToken({ userId, familyId: 'fam-42' });
    expect(tokenService.verifyRefreshToken(token)).toEqual({ userId, familyId: 'fam-42' });
  });

  it('rejects an access token presented as a refresh token', () => {
    const { token } = tokenService.signAccessToken({ userId, tokenVersion: 0 });
    expect(() => tokenService.verifyRefreshToken(token)).toThrowError(
      expect.objectContaining({ statusCode: 401, code: 'INVALID_REFRESH_TOKEN' }),
    );
  });

  it('rejects an expired refresh token', () => {
    vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
    const { token } = tokenService.generateRefreshToken({ userId, familyId: 'f' });
    vi.setSystemTime(new Date('2026-01-08T00:00:01Z'));
    expect(() => tokenService.verifyRefreshToken(token)).toThrowError(
      expect.objectContaining({ code: 'INVALID_REFRESH_TOKEN' }),
    );
  });
});
