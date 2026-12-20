import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import {
  encryptWithKey,
  decryptWithKey,
  TokenDecryptionError,
} from '../../src/modules/gmail/tokenCrypto.js';

const key = randomBytes(32).toString('base64');
const otherKey = randomBytes(32).toString('base64');
const refreshToken = '1//0gFAKE-refresh-token_abcdefghijklmnopqrstuvwxyz0123456789';

function flipChar(part) {
  const buf = Buffer.from(part, 'base64url');
  buf[0] ^= 0x01;
  return buf.toString('base64url');
}

describe('tokenCrypto (AES-256-GCM)', () => {
  it('round-trips and never contains the plaintext', () => {
    const enc = encryptWithKey(refreshToken, key);
    expect(enc.startsWith('v1.')).toBe(true);
    expect(enc).not.toContain('1//');
    expect(enc).not.toContain('refresh-token');
    expect(decryptWithKey(enc, key)).toBe(refreshToken);
  });

  it('uses a fresh IV every time', () => {
    const a = encryptWithKey(refreshToken, key);
    const b = encryptWithKey(refreshToken, key);
    expect(a).not.toBe(b);
    expect(a.split('.')[1]).not.toBe(b.split('.')[1]);
  });

  it.each([
    ['iv', 1],
    ['auth tag', 2],
    ['ciphertext', 3],
  ])('detects tampering with the %s', (_name, index) => {
    const parts = encryptWithKey(refreshToken, key).split('.');
    parts[index] = flipChar(parts[index]);
    expect(() => decryptWithKey(parts.join('.'), key)).toThrow(TokenDecryptionError);
  });

  it('fails with the wrong key', () => {
    const enc = encryptWithKey(refreshToken, key);
    expect(() => decryptWithKey(enc, otherKey)).toThrow(TokenDecryptionError);
  });

  it('rejects malformed payloads without leaking details', () => {
    for (const bad of ['', 'v1', 'v2.a.b.c', 'v1.a.b', 'v1.a.b.c.d', refreshToken]) {
      try {
        decryptWithKey(bad, key);
        throw new Error('should have failed');
      } catch (err) {
        expect(err).toBeInstanceOf(TokenDecryptionError);
        expect(err.message).toBe('Stored token could not be decrypted');
      }
    }
  });

  it('refuses a key that is not 32 bytes', () => {
    expect(() => encryptWithKey('x', Buffer.alloc(16).toString('base64'))).toThrow(/32 bytes/);
  });
});