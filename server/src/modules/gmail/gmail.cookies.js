// HTTP-only helpers for the OAuth nonce cookie (used by the controller).
// SameSite=Lax (not Strict) because the callback is a top-level redirect from
// accounts.google.com, and Strict cookies are not sent on cross-site navigations.
import { isProduction } from '../../config/env.js';
import { STATE_TTL_SECONDS } from './oauthState.js';

const NAME = 'pt_oauth_nonce';
const OPTIONS = Object.freeze({
  httpOnly: true,
  secure: isProduction,
  sameSite: 'lax',
  path: '/api/gmail/callback',
});

export function setNonceCookie(res, nonce) {
  res.cookie(NAME, nonce, { ...OPTIONS, maxAge: STATE_TTL_SECONDS * 1000 });
}

export function readNonceCookie(req) {
  const value = req.cookies?.[NAME];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function clearNonceCookie(res) {
  res.clearCookie(NAME, OPTIONS);
}