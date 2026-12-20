// The only place that talks to the User model. Returns plain objects.
import { User } from './user.model.js';
import { toPlain } from '../../common/utils/mongo.js';

async function create({ email, passwordHash }) {
  const doc = await User.create({ email, passwordHash });
  const { passwordHash: _omit, ...safe } = doc.toObject({ transform: false });
  return toPlain(safe);
}

/** Includes passwordHash: only for credential checks inside the auth service. */
async function findByEmailWithPassword(email) {
  return toPlain(await User.findOne({ email }).select('+passwordHash').lean());
}

async function findById(userId) {
  return toPlain(await User.findById(userId).lean());
}

async function findTokenVersion(userId) {
  const doc = await User.findById(userId).select('tokenVersion').lean();
  return doc ? doc.tokenVersion : null;
}

async function updatePasswordHash(userId, passwordHash) {
  await User.updateOne({ _id: userId }, { $set: { passwordHash } });
}

async function incrementTokenVersion(userId) {
  const doc = await User.findOneAndUpdate(
    { _id: userId },
    { $inc: { tokenVersion: 1 } },
    { returnDocument: 'after', projection: { tokenVersion: 1 } },
  ).lean();
  return doc ? doc.tokenVersion : null;
}

export const userRepository = {
  create,
  findByEmailWithPassword,
  findById,
  findTokenVersion,
  updatePasswordHash,
  incrementTokenVersion,
};