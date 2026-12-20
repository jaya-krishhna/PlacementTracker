// Pino logger. Secrets are redacted defensively, but the rule is still:
// never pass tokens, passwords, email bodies or prompts to the logger.
import pino from 'pino';
import { env, isTest } from '../config/env.js';

const usePretty = env.NODE_ENV === 'development';

export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.password',
      '*.passwordHash',
      '*.token',
      '*.accessToken',
      '*.refreshToken',
      '*.encryptedRefreshToken',
    ],
    censor: '[REDACTED]',
  },
  ...(usePretty
    ? { transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss' } } }
    : {}),
});
