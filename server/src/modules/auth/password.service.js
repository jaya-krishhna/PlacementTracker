// Argon2id password hashing. No I/O except the CPU-bound hash itself.
import argon2 from 'argon2';
import { argon2Options } from '../../config/security.js';

let dummyHashPromise;

/** A fixed hash used when the user does not exist, so timing does not reveal accounts. */
function getDummyHash() {
  dummyHashPromise ??= argon2.hash('dummy-password-for-timing-equalisation', argon2Options);
  return dummyHashPromise;
}

async function hashPassword(plain) {
  return argon2.hash(plain, argon2Options);
}

async function verifyPassword(hash, plain) {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false; // malformed hash: treat as a mismatch, never throw details
  }
}

/** Spends the same time as a real verify, then always returns false. */
async function verifyAgainstDummy(plain) {
  await verifyPassword(await getDummyHash(), plain);
  return false;
}

/** True when the stored hash was made with weaker/different parameters. */
function needsRehash(hash) {
  try {
    return argon2.needsRehash(hash, argon2Options);
  } catch {
    return false;
  }
}

export const passwordService = {
  hashPassword,
  verifyPassword,
  verifyAgainstDummy,
  needsRehash,
  warmUp: getDummyHash,
};
