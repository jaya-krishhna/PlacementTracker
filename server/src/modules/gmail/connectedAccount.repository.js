// The only place that talks to the ConnectedAccount model. Every query includes userId.
import mongoose from 'mongoose';
import { ConnectedAccount } from './connectedAccount.model.js';
import { toPlain } from '../../common/utils/mongo.js';

async function findByUser(userId) {
  return toPlain(await ConnectedAccount.findOne({ userId }).lean());
}

/** Includes encryptedRefreshToken: only for the Gmail service. */
async function findByUserWithToken(userId) {
  return toPlain(await ConnectedAccount.findOne({ userId }).select('+encryptedRefreshToken').lean());
}

/** Creates or replaces the user's connection. `set` holds the fields to write. */
async function upsert(userId, set) {
  const doc = await ConnectedAccount.findOneAndUpdate(
    { userId },
    { $set: { ...set, provider: 'google' } },
    { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true },
  ).lean();
  return toPlain(doc);
}

async function update(userId, set) {
  const doc = await ConnectedAccount.findOneAndUpdate(
    { userId },
    { $set: set },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  return toPlain(doc);
}

async function removeByUser(userId) {
  const res = await ConnectedAccount.deleteOne({ userId });
  return res.deletedCount === 1;
}

/** Users the scheduler should run for: active connections with a label chosen. */
async function findSchedulableUserIds() {
  const docs = await ConnectedAccount.find(
    { status: 'active', labelId: mongoose.trusted({ $ne: null }) },
    { userId: 1 },
  ).lean();
  return docs.map((d) => String(d.userId));
}

export const connectedAccountRepository = {
  findByUser,
  findByUserWithToken,
  upsert,
  update,
  removeByUser,
  findSchedulableUserIds,
};