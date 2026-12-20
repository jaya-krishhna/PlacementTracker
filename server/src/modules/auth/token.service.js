// JWT issue/verify. Pure apart from reading the clock and secrets.
// Access and refresh tokens use DIFFERENT secrets AND different audiences,
// so one can never be accepted as the other.
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { jwtConfig } from '../../config/security.js';
import { AppError } from '../../common/errors/AppError.js';
import { sha256, newId } from '../../common/utils/crypto.js';

const { algorithm, issuer, accessAudience, refreshAudience } = jwtConfig;

function signAccessToken({ userId, tokenVersion }) {
  const token = jwt.sign({ tokenVersion }, env.JWT_ACCESS_SECRET, {
    algorithm,
    issuer,
    audience: accessAudience,
    subject: String(userId),
    expiresIn: jwtConfig.accessTtlSeconds,
  });
  return { token, expiresIn: jwtConfig.accessTtlSeconds };
}

function verifyAccessToken(token) {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: [algorithm],
      issuer,
      audience: accessAudience,
    });
    if (typeof payload.sub !== 'string' || !Number.isInteger(payload.tokenVersion)) {
      throw new Error('bad payload');
    }
    return { userId: payload.sub, tokenVersion: payload.tokenVersion };
  } catch (err) {
    if (err?.name === 'TokenExpiredError') {
      throw AppError.unauthorized('TOKEN_EXPIRED', 'Access token expired');
    }
    throw AppError.unauthorized('INVALID_TOKEN', 'Invalid access token');
  }
}

/** Creates a refresh token for a family. Only its SHA-256 hash is ever stored. */
function generateRefreshToken({ userId, familyId }) {
  const token = jwt.sign({ fam: familyId }, env.JWT_REFRESH_SECRET, {
    algorithm,
    issuer,
    audience: refreshAudience,
    subject: String(userId),
    expiresIn: jwtConfig.refreshTtlSeconds,
    jwtid: newId(), // makes every token unique, even within the same second
  });
  return {
    token,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + jwtConfig.refreshTtlSeconds * 1000),
  };
}

function verifyRefreshToken(token) {
  try {
    const payload = jwt.verify(token, env.JWT_REFRESH_SECRET, {
      algorithms: [algorithm],
      issuer,
      audience: refreshAudience,
    });
    if (typeof payload.sub !== 'string' || typeof payload.fam !== 'string') {
      throw new Error('bad payload');
    }
    return { userId: payload.sub, familyId: payload.fam };
  } catch {
    throw AppError.unauthorized('INVALID_REFRESH_TOKEN', 'Invalid or expired refresh token');
  }
}

export const tokenService = {
  signAccessToken,
  verifyAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  hashToken: sha256,
  newFamilyId: newId,
};
