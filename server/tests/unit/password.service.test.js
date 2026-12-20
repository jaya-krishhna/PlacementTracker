import { describe, it, expect } from 'vitest';
import { passwordService } from '../../src/modules/auth/password.service.js';

describe('passwordService (Argon2id)', () => {
  it('hashes with Argon2id at the OWASP minimum parameters', async () => {
    const hash = await passwordService.hashPassword('correct-horse-battery');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).toContain('m=19456,t=2,p=1');
    expect(hash).not.toContain('correct-horse-battery');
  });

  it('uses a random salt (same password, different hashes)', async () => {
    const a = await passwordService.hashPassword('same-password');
    const b = await passwordService.hashPassword('same-password');
    expect(a).not.toBe(b);
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const hash = await passwordService.hashPassword('correct-horse-battery');
    expect(await passwordService.verifyPassword(hash, 'correct-horse-battery')).toBe(true);
    expect(await passwordService.verifyPassword(hash, 'wrong-password')).toBe(false);
  });

  it('returns false (not throw) for a malformed hash', async () => {
    expect(await passwordService.verifyPassword('not-a-hash', 'x')).toBe(false);
  });

  it('dummy verification always fails', async () => {
    expect(await passwordService.verifyAgainstDummy('anything')).toBe(false);
  });

  it('flags hashes made with weaker parameters for rehash', async () => {
    const argon2 = (await import('argon2')).default;
    const weak = await argon2.hash('pw', { type: argon2.argon2id, memoryCost: 8192, timeCost: 1, parallelism: 1 });
    expect(passwordService.needsRehash(weak)).toBe(true);
    expect(passwordService.needsRehash(await passwordService.hashPassword('pw'))).toBe(false);
  });
});
