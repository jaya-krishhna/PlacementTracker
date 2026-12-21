// The only place that talks to the EmailEvent model. Every query includes userId.
// (sanitizeFilter is ON: our own operators are wrapped in mongoose.trusted().)
import mongoose from 'mongoose';
import { EmailEvent } from './emailEvent.model.js';
import { toPlain } from '../../common/utils/mongo.js';

const { trusted } = mongoose;

// Statuses a sender decision may still move an email between. Anything that
// has reached the AI (processing/extracted/applied/...) is never touched.
export const SENDER_DECIDABLE_STATUSES = Object.freeze(['pending_sender', 'queued', 'ignored']);

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Of the given Gmail IDs, returns the set already stored for this user. */
async function findExistingMessageIds(userId, gmailMessageIds) {
  if (gmailMessageIds.length === 0) return new Set();
  const docs = await EmailEvent.find(
    { userId, gmailMessageId: trusted({ $in: gmailMessageIds }) },
    { gmailMessageId: 1 },
  ).lean();
  return new Set(docs.map((d) => d.gmailMessageId));
}

/**
 * Inserts one email record. Returns true if inserted, false if it already
 * existed (unique index), so a retried or overlapping sync never duplicates.
 */
async function insertIfNew(userId, data) {
  const res = await EmailEvent.updateOne(
    { userId, gmailMessageId: data.gmailMessageId },
    { $setOnInsert: { ...data, userId } },
    { upsert: true },
  );
  return (res.upsertedCount ?? 0) === 1;
}

async function list(userId, { status, page, limit }) {
  const filter = { userId };
  if (status) filter.status = status;
  const [docs, total] = await Promise.all([
    EmailEvent.find(filter)
      .sort({ receivedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    EmailEvent.countDocuments(filter),
  ]);
  return { items: docs.map(toPlain), total };
}

/**
 * Emails a sender rule could affect, still in a sender-decidable state.
 * `ignored` only counts when the AI never saw it (so a "not job related"
 * result from Phase 5 is never re-queued by a sender change).
 */
async function findDecidableForRule(userId, rule) {
  const senderMatch =
    rule.kind === 'address'
      ? { fromAddress: rule.value }
      : { fromDomain: trusted({ $regex: `(^|\\.)${escapeRegex(rule.value)}$` }) };
  const docs = await EmailEvent.find(
    {
      userId,
      ...senderMatch,
      $or: [
        { status: trusted({ $in: ['pending_sender', 'queued'] }) },
        { status: 'ignored', aiResult: trusted({ $exists: false }) },
      ],
    },
    { _id: 1, fromAddress: 1, fromDomain: 1, status: 1 },
  ).lean();
  return docs.map(toPlain);
}

/** Moves the given emails to `status`, only if they are still sender-decidable. */
async function setStatusIfDecidable(userId, ids, status) {
  if (ids.length === 0) return 0;
  const res = await EmailEvent.updateMany(
    { userId, _id: trusted({ $in: ids }), status: trusted({ $in: [...SENDER_DECIDABLE_STATUSES] }) },
    { $set: { status } },
  );
  return res.modifiedCount;
}

async function countByStatus(userId) {
  const rows = await EmailEvent.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(String(userId)) } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  return Object.fromEntries(rows.map((r) => [r._id, r.count]));
}

// ---- Phase 5: processing ----

export const MAX_ATTEMPTS = 3;

/** Emails stuck in `processing` (e.g. the server crashed) go back to the queue. */
async function requeueStale(userId, olderThan) {
  const res = await EmailEvent.updateMany(
    { userId, status: 'processing', updatedAt: trusted({ $lt: olderThan }) },
    { $set: { status: 'queued' } },
  );
  return res.modifiedCount;
}

/**
 * Atomically claims the OLDEST email waiting for the AI: `queued`, or `failed`
 * with attempts left. Only one worker can win a given email.
 * Returns the email as it was BEFORE the claim (so its old status is known).
 */
async function claimNext(userId, { excludeIds = [], onlyId = null } = {}) {
  const filter = {
    userId,
    $or: [{ status: 'queued' }, { status: 'failed', retryCount: trusted({ $lt: MAX_ATTEMPTS }) }],
  };
  if (onlyId) filter._id = onlyId;
  else if (excludeIds.length) filter._id = trusted({ $nin: excludeIds });
  const doc = await EmailEvent.findOneAndUpdate(
    filter,
    { $set: { status: 'processing' } },
    { sort: { receivedAt: 1, _id: 1 }, returnDocument: 'before' },
  ).lean();
  return toPlain(doc);
}

/** Puts a claimed email back the way it was (used when a run stops early). */
async function release(userId, id, status) {
  await EmailEvent.updateOne({ userId, _id: id, status: 'processing' }, { $set: { status } });
}

/** Stores a VALIDATED extraction. Only applies while the email is still claimed. */
async function saveExtraction(userId, id, { status, aiResult, aiMeta, confidence }) {
  const res = await EmailEvent.updateOne(
    { userId, _id: id, status: 'processing' },
    { $set: { status, aiResult, aiMeta, confidence, error: null } },
  );
  return res.modifiedCount === 1;
}

/** Records a failed attempt. `final` uses up all attempts (e.g. message deleted). */
async function markAttemptFailed(userId, id, { error, final = false }) {
  await EmailEvent.updateOne(
    { userId, _id: id, status: 'processing' },
    final
      ? { $set: { status: 'failed', error, retryCount: MAX_ATTEMPTS } }
      : { $set: { status: 'failed', error }, $inc: { retryCount: 1 } },
  );
}

async function findById(userId, id) {
  return toPlain(await EmailEvent.findOne({ userId, _id: id }).lean());
}

/** Resets an email for a fresh extraction, only from the allowed states. */
async function resetForReprocess(userId, id) {
  const doc = await EmailEvent.findOneAndUpdate(
    {
      userId,
      _id: id,
      $or: [
        { status: trusted({ $in: ['extracted', 'failed', 'needs_review'] }) },
        { status: 'ignored', aiResult: trusted({ $exists: true }) },
      ],
    },
    {
      $set: {
        status: 'queued',
        retryCount: 0,
        error: null,
        confidence: null,
        matchMethod: null,
        applyOutcome: null,
        reviewReason: null,
        candidateApplicationIds: [],
      },
      $unset: { aiResult: 1, aiMeta: 1 },
    },
    { returnDocument: 'after' },
  ).lean();
  return toPlain(doc);
}

async function countQueued(userId) {
  return EmailEvent.countDocuments({
    userId,
    $or: [{ status: 'queued' }, { status: 'failed', retryCount: trusted({ $lt: MAX_ATTEMPTS }) }],
  });
}

// ---- Phase 6: applying ----

export const APPLY_CLAIM_STALE_MS = 5 * 60 * 1000;

/**
 * Atomically claims the OLDEST extracted email for applying. A claim older
 * than APPLY_CLAIM_STALE_MS (crashed run) can be taken over. Only one worker
 * can hold a given email at a time.
 */
async function claimNextExtracted(userId, now = new Date()) {
  const doc = await EmailEvent.findOneAndUpdate(
    {
      userId,
      status: 'extracted',
      $or: [
        { applyClaimedAt: null },
        { applyClaimedAt: trusted({ $lt: new Date(now.getTime() - APPLY_CLAIM_STALE_MS) }) },
      ],
    },
    { $set: { applyClaimedAt: now } },
    { sort: { receivedAt: 1, _id: 1 }, returnDocument: 'after' },
  ).lean();
  return toPlain(doc);
}

async function releaseApplyClaim(userId, id) {
  await EmailEvent.updateOne({ userId, _id: id }, { $set: { applyClaimedAt: null } });
}

/** Most recent application linked to another email in the same thread. */
async function findThreadApplicationId(userId, threadId, excludeEmailId) {
  if (!threadId) return null;
  const doc = await EmailEvent.findOne(
    { userId, threadId, _id: trusted({ $ne: excludeEmailId }), applicationId: trusted({ $ne: null }) },
    { applicationId: 1 },
  )
    .sort({ receivedAt: -1 })
    .lean();
  return doc ? String(doc.applicationId) : null;
}

/** Final step of applying: only after the application write succeeded. */
async function markApplied(userId, id, { applicationId, matchMethod, applyOutcome }) {
  const res = await EmailEvent.updateOne(
    { userId, _id: id, status: trusted({ $in: ['extracted', 'needs_review'] }) },
    {
      $set: {
        status: 'applied',
        applicationId,
        matchMethod,
        applyOutcome,
        reviewReason: null,
        candidateApplicationIds: [],
        applyClaimedAt: null,
      },
    },
  );
  return res.modifiedCount === 1;
}

async function markNeedsReview(userId, id, { reviewReason, candidateApplicationIds }) {
  await EmailEvent.updateOne(
    { userId, _id: id, status: 'extracted' },
    { $set: { status: 'needs_review', reviewReason, candidateApplicationIds, applyClaimedAt: null } },
  );
}

/** Review panel "dismiss": the email is kept but never applied. */
async function dismissReview(userId, id) {
  const res = await EmailEvent.updateOne(
    { userId, _id: id, status: 'needs_review' },
    { $set: { status: 'ignored', reviewReason: 'dismissed', candidateApplicationIds: [] } },
  );
  return res.modifiedCount === 1;
}

async function countByStatusValue(userId, status) {
  return EmailEvent.countDocuments({ userId, status });
}

/** Data rule: deleting an application unlinks its emails (and drops it from review candidates). */
async function unlinkApplication(userId, applicationId) {
  const [linked] = await Promise.all([
    EmailEvent.updateMany({ userId, applicationId }, { $set: { applicationId: null } }),
    EmailEvent.updateMany(
      { userId, candidateApplicationIds: applicationId },
      { $pull: { candidateApplicationIds: applicationId } },
    ),
  ]);
  return linked.modifiedCount;
}

async function deleteAllForUser(userId) {
  const res = await EmailEvent.deleteMany({ userId });
  return res.deletedCount;
}

export const emailEventRepository = {
  findExistingMessageIds,
  insertIfNew,
  list,
  findDecidableForRule,
  setStatusIfDecidable,
  countByStatus,
  requeueStale,
  claimNext,
  release,
  saveExtraction,
  markAttemptFailed,
  findById,
  resetForReprocess,
  countQueued,
  claimNextExtracted,
  releaseApplyClaim,
  findThreadApplicationId,
  markApplied,
  markNeedsReview,
  dismissReview,
  countByStatusValue,
  unlinkApplication,
  deleteAllForUser,
};