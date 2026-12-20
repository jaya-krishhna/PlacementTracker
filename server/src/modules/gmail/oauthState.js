// Signed, short-lived OAuth `state` for the Google callback (which has no
// Authorization header). It carries the user id, a purpose claim and the
// SHA-256 of a nonce that is ALSO set as an HttpOnly cookie on the browser
// that started the flow. The callback requires both to match, so a state
// minted by someone else cannot be replayed in a victim's browser.
import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import { env } from '../../config/env.js';
import { sha256 } from '../../common/utils/crypto.js';

const PURPOSE = 'gmail_connect';
const AUDIENCE = 'placement-tracker:oauth-state'; // never accepted as an access token
const ISSUER = 'placement-tracker';
export const STATE_TTL_SECONDS = 10 * 60;

export function createOAuthState(userId) {
  const nonce = randomBytes(32).toString('base64url');
  const state = jwt.sign({ purpose: PURPOSE, nh: sha256(nonce) }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    audience: AUDIENCE,
    issuer: ISSUER,
    subject: String(userId),
    expiresIn: STATE_TTL_SECONDS,
  });
  return { state, nonce };
}

/** Returns the user id, or null if the state is invalid, expired or the nonce does not match. */
export function verifyOAuthState(state, nonce) {
  if (!state || !nonce) return null;
  try {
    const payload = jwt.verify(state, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      audience: AUDIENCE,
      issuer: ISSUER,
    });
    if (payload.purpose !== PURPOSE || typeof payload.sub !== 'string') return null;
    if (payload.nh !== sha256(nonce)) return null;
    return payload.sub;
  } catch {
    return null;
  }
}