// AES-256-GCM encryption for Gmail refresh tokens at rest.
// Format: "v1.<iv>.<authTag>.<ciphertext>" (each part base64url).
// GCM authenticates the data: any change to iv, tag or ciphertext, or the
// wrong key, makes decryption fail instead of returning garbage.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12; // recommended nonce size for GCM
const TAG_BYTES = 16;

export class TokenDecryptionError extends Error {
  constructor() {
    super('Stored token could not be decrypted');
    this.name = 'TokenDecryptionError';
  }
}

function toKey(keyBase64) {
  const key = Buffer.from(keyBase64, 'base64');
  if (key.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY must decode to 32 bytes');
  return key;
}

/** Pure functions taking the key explicitly (easy to test with any key). */
export function encryptWithKey(plaintext, keyBase64) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, toKey(keyBase64), iv, { authTagLength: TAG_BYTES });
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
}

export function decryptWithKey(payload, keyBase64) {
  try {
    const [version, ivB64, tagB64, dataB64, extra] = String(payload).split('.');
    if (version !== VERSION || !ivB64 || !tagB64 || !dataB64 || extra !== undefined) {
      throw new Error('bad format');
    }
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new Error('bad sizes');
    const decipher = createDecipheriv(ALGORITHM, toKey(keyBase64), iv, { authTagLength: TAG_BYTES });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    throw new TokenDecryptionError(); // never expose why (or any part of the data)
  }
}