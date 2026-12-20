// Auth business logic. No Express, no req/res.
import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { isDuplicateKeyError } from '../../common/utils/mongo.js';
import { logger } from '../../common/logger.js';
import { userRepository } from '../users/user.repository.js';
import { refreshTokenRepository } from './refreshToken.repository.js';
import { passwordService } from './password.service.js';
import { tokenService } from './token.service.js';

const invalidCredentials = () =>
  AppError.unauthorized('INVALID_CREDENTIALS', 'Invalid email or password');

const invalidRefresh = () =>
  AppError.unauthorized('INVALID_REFRESH_TOKEN', 'Invalid or expired refresh token');

function toPublicUser(user) {
  return { id: user.id, email: user.email, createdAt: user.createdAt };
}

async function issueSession(user, familyId) {
  const refresh = tokenService.generateRefreshToken({ userId: user.id, familyId });
  await refreshTokenRepository.create({
    userId: user.id,
    familyId,
    tokenHash: refresh.tokenHash,
    expiresAt: refresh.expiresAt,
  });
  const access = tokenService.signAccessToken({
    userId: user.id,
    tokenVersion: user.tokenVersion,
  });
  return {
    accessToken: access.token,
    expiresIn: access.expiresIn,
    refreshToken: refresh.token,
    refreshExpiresAt: refresh.expiresAt,
    user: toPublicUser(user),
  };
}

async function register({ email, password }) {
  const passwordHash = await passwordService.hashPassword(password);
  try {
    const user = await userRepository.create({ email, passwordHash });
    return toPublicUser(user);
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw AppError.conflict('EMAIL_TAKEN', 'An account with this email already exists');
    }
    throw err;
  }
}

async function login({ email, password }) {
  const user = await userRepository.findByEmailWithPassword(email);
  if (!user) {
    await passwordService.verifyAgainstDummy(password); // equalise timing
    throw invalidCredentials();
  }
  const ok = await passwordService.verifyPassword(user.passwordHash, password);
  if (!ok) throw invalidCredentials();

  if (passwordService.needsRehash(user.passwordHash)) {
    await userRepository.updatePasswordHash(user.id, await passwordService.hashPassword(password));
  }
  return issueSession(user, tokenService.newFamilyId());
}

/**
 * Rotates a refresh token. Presenting a token that was already rotated or
 * revoked is treated as theft: the whole family is revoked.
 */
async function refresh(rawToken) {
  if (!rawToken) throw AppError.unauthorized('REFRESH_TOKEN_MISSING', 'Refresh token missing');

  const { userId, familyId } = tokenService.verifyRefreshToken(rawToken);
  if (!mongoose.isValidObjectId(userId)) throw invalidRefresh();

  const tokenHash = tokenService.hashToken(rawToken);
  const record = await refreshTokenRepository.findByHash(userId, tokenHash);
  if (!record || record.familyId !== familyId) throw invalidRefresh();

  const reuseDetected = async () => {
    await refreshTokenRepository.revokeFamily(userId, familyId);
    logger.warn({ userId, familyId }, 'Refresh token reuse detected; family revoked');
    return AppError.unauthorized('REFRESH_TOKEN_REUSED', 'Refresh token was already used');
  };

  if (record.revokedAt) throw await reuseDetected();

  const user = await userRepository.findById(userId);
  if (!user) throw invalidRefresh();

  const next = tokenService.generateRefreshToken({ userId, familyId });
  const rotated = await refreshTokenRepository.markRotated(userId, tokenHash, next.tokenHash);
  if (!rotated) throw await reuseDetected(); // lost a concurrent race

  await refreshTokenRepository.create({
    userId,
    familyId,
    tokenHash: next.tokenHash,
    expiresAt: next.expiresAt,
  });
  const access = tokenService.signAccessToken({ userId, tokenVersion: user.tokenVersion });

  return {
    accessToken: access.token,
    expiresIn: access.expiresIn,
    refreshToken: next.token,
    refreshExpiresAt: next.expiresAt,
    user: toPublicUser(user),
  };
}

/** Revokes the current login's family. Idempotent: never fails on a bad token. */
async function logout(rawToken) {
  if (!rawToken) return;
  try {
    const { userId, familyId } = tokenService.verifyRefreshToken(rawToken);
    if (!mongoose.isValidObjectId(userId)) return;
    const record = await refreshTokenRepository.findByHash(userId, tokenService.hashToken(rawToken));
    if (record) await refreshTokenRepository.revokeFamily(userId, familyId);
  } catch (err) {
    if (!(err instanceof AppError)) throw err;
  }
}

/** Revokes every family and invalidates all existing access tokens at once. */
async function logoutAll(userId) {
  await refreshTokenRepository.revokeAllForUser(userId);
  await userRepository.incrementTokenVersion(userId);
}

async function getMe(userId) {
  const user = await userRepository.findById(userId);
  if (!user) throw AppError.unauthorized('USER_NOT_FOUND', 'User no longer exists');
  return toPublicUser(user);
}

/** Used by the auth middleware: JWT check + tokenVersion check. */
async function authenticateAccessToken(token) {
  const { userId, tokenVersion } = tokenService.verifyAccessToken(token);
  if (!mongoose.isValidObjectId(userId)) throw AppError.unauthorized('INVALID_TOKEN', 'Invalid access token');
  const currentVersion = await userRepository.findTokenVersion(userId);
  if (currentVersion === null || currentVersion !== tokenVersion) {
    throw AppError.unauthorized('TOKEN_REVOKED', 'Access token has been revoked');
  }
  return { userId };
}

export const authService = {
  register,
  login,
  refresh,
  logout,
  logoutAll,
  getMe,
  authenticateAccessToken,
};
