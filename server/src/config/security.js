// Every security-related constant lives here, so tuning never touches logic.
import argon2 from 'argon2';
import { usesHttps } from './env.js';
import { passwordPolicy, REFRESH_COOKIE_NAME } from './constants.js';

export { passwordPolicy };

export const jwtConfig = Object.freeze({
  algorithm: 'HS256',
  issuer: 'placement-tracker',
  accessAudience: 'placement-tracker:access',
  refreshAudience: 'placement-tracker:refresh',
  accessTtlSeconds: 15 * 60, // 15 minutes
  refreshTtlSeconds: 7 * 24 * 60 * 60, // 7 days
});

export const refreshCookie = Object.freeze({
  name: REFRESH_COOKIE_NAME,
  options: Object.freeze({
    httpOnly: true,
    secure: usesHttps, // only over HTTPS; http://localhost (dev or Docker) cannot use Secure cookies
    sameSite: 'strict', // localhost:3000 and localhost:8080 are the same site
    path: '/api/auth', // cookie only travels to auth endpoints
  }),
});

// OWASP minimum for Argon2id: 19 MiB memory, 2 iterations, parallelism 1.
export const argon2Options = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19 * 1024, // KiB
  timeCost: 2,
  parallelism: 1,
});

const FIFTEEN_MIN = 15 * 60 * 1000;

export const rateLimits = Object.freeze({
  global: { windowMs: FIFTEEN_MIN, limit: 300 }, // per IP, all routes
  register: { windowMs: FIFTEEN_MIN, limit: 10 }, // per IP + email
  login: { windowMs: FIFTEEN_MIN, limit: 10 }, // failed attempts per IP + email
  authPerIp: { windowMs: FIFTEEN_MIN, limit: 50 }, // register+login per IP, any email
  refresh: { windowMs: FIFTEEN_MIN, limit: 30 }, // per IP
  pipelinePerUser: { windowMs: 60 * 1000, limit: 10 }, // sync / process / apply, per user
});