// HTTP-only helpers for the refresh-token cookie (used by the controller).
import { refreshCookie } from '../../config/security.js';

export function readRefreshCookie(req) {
  const value = req.cookies?.[refreshCookie.name];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function setRefreshCookie(res, token, expiresAt) {
  res.cookie(refreshCookie.name, token, { ...refreshCookie.options, expires: expiresAt });
}

export function clearRefreshCookie(res) {
  res.clearCookie(refreshCookie.name, refreshCookie.options);
}
