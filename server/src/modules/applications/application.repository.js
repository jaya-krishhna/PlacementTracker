// The only place that talks to the Application model. Every query includes userId.
//
// NOTE: mongoose `sanitizeFilter` is ON (config/db.js), which neutralises any
// `$` operator inside a filter value. Operators we build ourselves must be
// wrapped in mongoose.trusted(), otherwise they silently match nothing.
import mongoose from 'mongoose';
import { Application } from './application.model.js';
import { toPlain } from '../../common/utils/mongo.js';
import { TERMINAL_STATUSES } from '../../common/enums.js';

const { trusted } = mongoose;

const SORTS = {
  updatedAt: { updatedAt: 1 },
  '-updatedAt': { updatedAt: -1 },
  appliedDate: { appliedDate: 1 },
  '-appliedDate': { appliedDate: -1 },
  companyName: { companyName: 1 },
  '-companyName': { companyName: -1 },
  nextAt: { nextAt: 1 },
  '-nextAt': { nextAt: -1 },
};

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Builds the filter and sort for list(). Exported for unit tests (no DB needed). */
export function buildListQuery(userId, { q, status, sort = '-updatedAt' } = {}) {
  const filter = { userId };
  if (status) filter.status = status;
  if (q) {
    const pattern = escapeRegex(q);
    filter.$or = [
      { companyName: trusted({ $regex: pattern, $options: 'i' }) },
      { role: trusted({ $regex: pattern, $options: 'i' }) },
    ];
  }
  // _id as tie-breaker keeps pagination stable.
  return { filter, sort: { ...(SORTS[sort] ?? SORTS['-updatedAt']), _id: -1 } };
}

async function create(userId, data) {
  const doc = await Application.create({ ...data, userId });
  return toPlain(doc.toObject({ transform: false }));
}

async function findById(userId, id) {
  return toPlain(await Application.findOne({ _id: id, userId }).lean());
}

async function list(userId, { q, status, sort, page, limit }) {
  const { filter, sort: sortSpec } = buildListQuery(userId, { q, status, sort });
  const [docs, total] = await Promise.all([
    Application.find(filter)
      .sort(sortSpec)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Application.countDocuments(filter),
  ]);
  return { items: docs.map(toPlain), total };
}

async function update(userId, id, set) {
  const doc = await Application.findOneAndUpdate(
    { _id: id, userId },
    { $set: set },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  return toPlain(doc);
}

async function remove(userId, id) {
  const res = await Application.deleteOne({ _id: id, userId });
  return res.deletedCount === 1;
}

async function countByStatus(userId) {
  // Aggregation does not cast types, so convert userId explicitly.
  const rows = await Application.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(String(userId)) } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  return rows.map((r) => ({ status: r._id, count: r.count }));
}

async function countActionRequired(userId) {
  return Application.countDocuments({
    userId,
    actionRequired: true,
    status: trusted({ $nin: [...TERMINAL_STATUSES] }),
  });
}

async function findUpcoming(userId, from, to, limit) {
  const docs = await Application.find({
    userId,
    nextAt: trusted({ $gte: from, $lte: to }),
    status: trusted({ $nin: [...TERMINAL_STATUSES] }),
  })
    .sort({ nextAt: 1, _id: 1 })
    .limit(limit)
    .lean();
  return docs.map(toPlain);
}

// ---- Phase 6: applying emails ----

async function findByCompanyKey(userId, key) {
  return (await Application.find({ userId, companyKey: key }).lean()).map(toPlain);
}

async function findByCreatedFromEmail(userId, emailEventId) {
  return toPlain(await Application.findOne({ userId, createdFromEmailEventId: emailEventId }).lean());
}

/**
 * Updates from an email only if this email is NEWER than the last applied one
 * (checked atomically in the filter). Returns null when the application has
 * moved on in the meantime, so the caller can fall back to filling empty fields.
 */
async function updateIfNewer(userId, id, set, receivedAt) {
  const doc = await Application.findOneAndUpdate(
    {
      _id: id,
      userId,
      $or: [{ lastEmailAt: null }, { lastEmailAt: trusted({ $lt: new Date(receivedAt) }) }],
    },
    { $set: set },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  return toPlain(doc);
}

export const applicationRepository = {
  create,
  findById,
  list,
  update,
  remove,
  countByStatus,
  countActionRequired,
  findUpcoming,
  findByCompanyKey,
  findByCreatedFromEmail,
  updateIfNewer,
};