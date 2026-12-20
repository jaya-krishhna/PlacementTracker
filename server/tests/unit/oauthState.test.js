import { describe, it, expect, afterEach, vi } from 'vitest';
import { createOAuthState, verifyOAuthState } from '../../src/modules/gmail/oauthState.js';
import { tokenService } from '../../src/modules/auth/token.service.js';

const userId = '6650f0c2a1b2c3d4e5f60718';

afterEach(() => vi.useRealTimers());

describe('OAuth state', () => {
  it('verifies with the matching nonce and returns the user id', () => {
    const { state, nonce } = createOAuthState(userId);
    expect(verifyOAuthState(state, nonce)).toBe(userId);
  });

  it('rejects a missing or different nonce (state replayed in another browser)', () => {
    const { state } = createOAuthState(userId);
    const other = createOAuthState(userId);
    expect(verifyOAuthState(state, null)).toBeNull();
    expect(verifyOAuthState(state, other.nonce)).toBeNull();
  });

  it('rejects a tampered or expired state', () => {
    const { state, nonce } = createOAuthState(userId);
    expect(verifyOAuthState(`${state}x`, nonce)).toBeNull();

    vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
    const fresh = createOAuthState(userId);
    vi.setSystemTime(new Date('2026-01-01T00:10:01Z'));
    expect(verifyOAuthState(fresh.state, fresh.nonce)).toBeNull();
  });

  it('is not interchangeable with access tokens (different audience)', () => {
    const { state, nonce } = createOAuthState(userId);
    expect(() => tokenService.verifyAccessToken(state)).toThrowError(
      expect.objectContaining({ code: 'INVALID_TOKEN' }),
    );
    const { token } = tokenService.signAccessToken({ userId, tokenVersion: 0 });
    expect(verifyOAuthState(token, nonce)).toBeNull();
  });
});