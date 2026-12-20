// The only place that talks to the SenderRule model. Every query includes userId.
import { SenderRule } from './sender.model.js';
import { toPlain } from '../../common/utils/mongo.js';

async function findAllForUser(userId) {
  return (await SenderRule.find({ userId }).lean()).map(toPlain);
}

async function findById(userId, id) {
  return toPlain(await SenderRule.findOne({ _id: id, userId }).lean());
}

async function findOne(userId, kind, value) {
  return toPlain(await SenderRule.findOne({ userId, kind, value }).lean());
}

async function list(userId, { status, kind, page, limit }) {
  const filter = { userId };
  if (status) filter.status = status;
  if (kind) filter.kind = kind;
  const [docs, total] = await Promise.all([
    SenderRule.find(filter)
      .sort({ messageCount: -1, value: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    SenderRule.countDocuments(filter),
  ]);
  return { items: docs.map(toPlain), total };
}

/**
 * Records detected senders in one round trip. Each entry: { kind, value, count }.
 * New rules start as pending/detected; existing rules only get their count bumped.
 * Returns how many rules were newly created.
 */
async function recordDetected(userId, entries) {
  if (entries.length === 0) return 0;
  const res = await SenderRule.bulkWrite(
    entries.map(({ kind, value, count }) => ({
      updateOne: {
        filter: { userId, kind, value },
        update: {
          $inc: { messageCount: count },
          $setOnInsert: { status: 'pending', source: 'detected' },
        },
        upsert: true,
      },
    })),
    { ordered: false },
  );
  return res.upsertedCount ?? 0;
}

async function create(userId, data) {
  const doc = await SenderRule.create({ ...data, userId });
  return toPlain(doc.toObject({ transform: false }));
}

async function updateStatus(userId, id, status) {
  return toPlain(
    await SenderRule.findOneAndUpdate(
      { _id: id, userId },
      { $set: { status } },
      { returnDocument: 'after', runValidators: true },
    ).lean(),
  );
}

async function deleteAllForUser(userId) {
  const res = await SenderRule.deleteMany({ userId });
  return res.deletedCount;
}

export const senderRepository = {
  findAllForUser,
  findById,
  findOne,
  list,
  recordDetected,
  create,
  updateStatus,
  deleteAllForUser,
};