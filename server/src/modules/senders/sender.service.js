// Sender rules: listing, approving/excluding, manual add, and re-evaluating
// affected emails when a decision changes. No Express.
import { AppError } from '../../common/errors/AppError.js';
import { isDuplicateKeyError } from '../../common/utils/mongo.js';
import { senderRepository } from './sender.repository.js';
import { emailEventRepository } from '../emails/emailEvent.repository.js';
import { resolveSenderStatus, emailStatusFor } from './processors/resolveStatus.js';

const notFound = () => AppError.notFound('SENDER_NOT_FOUND', 'Sender rule not found');

function toSenderResponse(rule) {
  return {
    id: rule.id,
    kind: rule.kind,
    value: rule.value,
    status: rule.status,
    source: rule.source,
    messageCount: rule.messageCount ?? 0,
    createdAt: rule.createdAt?.toISOString?.() ?? null,
    updatedAt: rule.updatedAt?.toISOString?.() ?? null,
  };
}

/**
 * Recomputes the status of every still-undecided email this rule could
 * affect, using ALL of the user's rules (so precedence is always applied).
 * Returns how many emails moved to each status.
 */
async function reevaluateForRule(userId, rule) {
  const [rules, emails] = await Promise.all([
    senderRepository.findAllForUser(userId),
    emailEventRepository.findDecidableForRule(userId, rule),
  ]);

  const groups = { queued: [], ignored: [], pending_sender: [] };
  for (const email of emails) {
    const target = emailStatusFor(
      resolveSenderStatus(rules, { address: email.fromAddress, domain: email.fromDomain }),
    );
    if (target !== email.status) groups[target].push(email.id);
  }

  const moved = {};
  for (const [status, ids] of Object.entries(groups)) {
    moved[status] = await emailEventRepository.setStatusIfDecidable(userId, ids, status);
  }
  return moved;
}

async function list(userId, query) {
  const { page, limit } = query;
  const { items, total } = await senderRepository.list(userId, query);
  return { items: items.map(toSenderResponse), page, limit, total, totalPages: Math.ceil(total / limit) };
}

async function setStatus(userId, id, status) {
  const rule = await senderRepository.updateStatus(userId, id, status);
  if (!rule) throw notFound();
  const emailsMoved = await reevaluateForRule(userId, rule);
  return { sender: toSenderResponse(rule), emailsMoved };
}

async function addManual(userId, { kind, value, status }) {
  let rule;
  try {
    rule = await senderRepository.create(userId, { kind, value, status, source: 'manual' });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw AppError.conflict('SENDER_EXISTS', 'This sender already exists. Change its status instead.');
    }
    throw err;
  }
  const emailsMoved = await reevaluateForRule(userId, rule);
  return { sender: toSenderResponse(rule), emailsMoved };
}

export const senderService = { list, setStatus, addManual, reevaluateForRule };