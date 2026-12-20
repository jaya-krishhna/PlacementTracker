// Rate limiters. These are factories, so every createApp() call gets fresh
// in-memory stores (keeps tests independent). The in-memory store is fine
// for a single-process demo.
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { rateLimits } from '../../config/security.js';
import { AppError } from '../errors/AppError.js';

function handler(req, res, next) {
  const resetTime = req.rateLimit?.resetTime;
  const retryAfterSeconds = resetTime
    ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
    : 60;
  res.set('Retry-After', String(retryAfterSeconds));
  next(AppError.tooManyRequests(`Too many requests. Try again in ${retryAfterSeconds} seconds.`));
}

function emailFromBody(req) {
  const email = req.body?.email;
  return typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : '';
}

const ipKey = (req) => ipKeyGenerator(req.ip ?? '');
const ipEmailKey = (req) => `${ipKey(req)}|${emailFromBody(req)}`;

function build(config, extra = {}) {
  return rateLimit({
    windowMs: config.windowMs,
    limit: config.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler,
    ...extra,
  });
}

export const createGlobalLimiter = () => build(rateLimits.global, { keyGenerator: ipKey });

export const createRegisterLimiter = () =>
  build(rateLimits.register, { keyGenerator: ipEmailKey });

// Only failed logins count, so a user who logs in correctly is never blocked.
export const createLoginLimiter = () =>
  build(rateLimits.login, { keyGenerator: ipEmailKey, skipSuccessfulRequests: true });

// Caps one IP that rotates through many emails.
export const createAuthPerIpLimiter = () =>
  build(rateLimits.authPerIp, { keyGenerator: ipKey, skipSuccessfulRequests: true });

export const createRefreshLimiter = () => build(rateLimits.refresh, { keyGenerator: ipKey });

// Per logged-in user (use AFTER requireAuth). For sync, process and apply.
export const createPerUserLimiter = (config = rateLimits.pipelinePerUser) =>
  build(config, { keyGenerator: (req) => `user:${req.auth?.userId ?? ipKey(req)}` });