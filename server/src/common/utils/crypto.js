import { createHash, randomUUID } from 'node:crypto';

/** SHA-256 hex digest. Used to store refresh tokens without storing the token. */
export function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function newId() {
  return randomUUID();
}
