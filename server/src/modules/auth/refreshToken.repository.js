// The only place that talks to the RefreshToken model. Every query is scoped by userId.
import { RefreshToken } from './refreshToken.model.js';
import { toPlain } from '../../common/utils/mongo.js';

async function create({ userId, familyId, tokenHash, expiresAt }) {
  const doc = await RefreshToken.create({ userId, familyId, tokenHash, expiresAt });
  return toPlain(doc.toObject({ transform: false }));
}

async function findByHash(userId, tokenHash) {
  return toPlain(await RefreshToken.findOne({ userId, tokenHash }).lean());
}

/**
 * Atomically marks an ACTIVE token as rotated. Returns null if the token was
 * already revoked (e.g. a concurrent refresh won the race), which the service
 * treats as reuse.
 */
async function markRotated(userId, tokenHash, replacedByHash) {
  const doc = await RefreshToken.findOneAndUpdate(
    { userId, tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date(), replacedByHash } },
    { returnDocument: 'after' },
  ).lean();
  return toPlain(doc);
}

async function revokeFamily(userId, familyId) {
  const res = await RefreshToken.updateMany(
    { userId, familyId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
  return res.modifiedCount;
}

async function revokeAllForUser(userId) {
  const res = await RefreshToken.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
  return res.modifiedCount;
}

export const refreshTokenRepository = {
  create,
  findByHash,
  markRotated,
  revokeFamily,
  revokeAllForUser,
};