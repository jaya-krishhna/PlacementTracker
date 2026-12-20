// Metadata sync: reads ONLY the selected label (by label ID; never `q`),
// stores From/Subject/Date/thread per message, and detects senders.
// No bodies are fetched here. No Express.
import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/logger.js';
import { tryAcquire, release } from '../../common/utils/userLock.js';
import { gmailClient } from '../gmail/gmail.client.js';
import { gmailService } from '../gmail/gmail.service.js';
import { senderRepository } from '../senders/sender.repository.js';
import { emailEventRepository } from './emailEvent.repository.js';
import { parseFrom } from '../senders/processors/parseFrom.js';
import { resolveSenderStatus, emailStatusFor } from '../senders/processors/resolveStatus.js';
import { isFreeMailDomain } from '../senders/processors/freeMailDomains.js';

const METADATA_CONCURRENCY = 5;

function chunks(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function receivedAtOf(meta) {
  if (Number.isFinite(meta.internalDate)) return new Date(meta.internalDate);
  const parsed = Date.parse(meta.date);
  return Number.isNaN(parsed) ? new Date() : new Date(parsed);
}

/** Pure: Gmail metadata + current rules -> the email record to store. */
export function buildEmailRecord(meta, rules) {
  const sender = parseFrom(meta.from);
  const base = {
    gmailMessageId: meta.id,
    threadId: meta.threadId ?? null,
    subject: String(meta.subject ?? '').slice(0, 998),
    receivedAt: receivedAtOf(meta),
  };
  if (!sender) {
    return { ...base, fromAddress: null, fromDomain: null, status: 'ignored', error: 'Unparseable From header' };
  }
  const status = emailStatusFor(resolveSenderStatus(rules, sender));
  return { ...base, fromAddress: sender.address, fromDomain: sender.domain, status };
}

/** Pure: sender rules to record for newly inserted emails, with counts. */
export function detectedSenderEntries(records) {
  const counts = new Map();
  const bump = (kind, value) => {
    const key = `${kind}|${value}`;
    counts.set(key, { kind, value, count: (counts.get(key)?.count ?? 0) + 1 });
  };
  for (const r of records) {
    if (!r.fromAddress) continue;
    bump('address', r.fromAddress);
    if (!isFreeMailDomain(r.fromDomain)) bump('domain', r.fromDomain);
  }
  return [...counts.values()];
}

/** Public entry point: one sync at a time per user. */
async function syncUser(userId) {
  const key = `sync:${userId}`;
  if (!tryAcquire(key)) throw AppError.conflict('SYNC_IN_PROGRESS', 'A sync is already running for this account');
  try {
    return await runSync(userId);
  } finally {
    release(key);
  }
}

async function runSync(userId) {
  const started = Date.now();
  const { account, refreshToken } = await gmailService.getUsableAccount(userId);
  if (!account.labelId) throw AppError.conflict('LABEL_NOT_SELECTED', 'Choose a Gmail label first');

  const labelNotFound = AppError.notFound('LABEL_NOT_FOUND', 'Label not found, please reselect');
  const gmail = async (fn) => {
    try {
      return await fn();
    } catch (err) {
      return gmailService.handleGmailError(userId, err, { notFound: labelNotFound });
    }
  };

  const mailbox = gmailClient.openMailbox(refreshToken);
  await gmail(() => mailbox.getLabel(account.labelId)); // deleted label -> 404 "please reselect"

  // 1) Collect NEW message IDs, newest first. Full pagination on the first run;
  //    afterwards stop at the first page that contains an already-known ID.
  const firstRun = !account.lastSyncedAt;
  const newMessages = [];
  const seen = new Set();
  let pageToken = null;
  let pagesScanned = 0;
  let alreadyKnown = 0;
  do {
    const page = await gmail(() => mailbox.listMessageIds(account.labelId, pageToken));
    pagesScanned += 1;
    const existing = await emailEventRepository.findExistingMessageIds(userId, page.messages.map((m) => m.id));
    for (const m of page.messages) {
      if (existing.has(m.id)) alreadyKnown += 1;
      else if (!seen.has(m.id)) {
        seen.add(m.id);
        newMessages.push(m);
      }
    }
    if (!firstRun && existing.size > 0) break;
    pageToken = page.nextPageToken;
  } while (pageToken);

  // 2) Fetch metadata OLDEST first and insert in order, stopping at the first
  //    failure. Stored emails therefore always form a contiguous oldest block,
  //    so the next incremental run (which stops at known IDs) leaves no gaps.
  const byStatus = { pending_sender: 0, queued: 0, ignored: 0 };
  let inserted = 0;
  let sendersDetected = 0;

  for (const batch of chunks([...newMessages].reverse(), METADATA_CONCURRENCY)) {
    const results = await Promise.allSettled(batch.map((m) => mailbox.getMessageMetadata(m.id)));
    const failedAt = results.findIndex((r) => r.status === 'rejected');
    const fetched = (failedAt === -1 ? results : results.slice(0, failedAt)).map((r) => r.value);

    const rules = await senderRepository.findAllForUser(userId);
    const insertedRecords = [];
    for (const meta of fetched) {
      const record = buildEmailRecord(meta, rules);
      if (await emailEventRepository.insertIfNew(userId, record)) {
        inserted += 1;
        byStatus[record.status] += 1;
        insertedRecords.push(record);
      }
    }
    sendersDetected += await senderRepository.recordDetected(userId, detectedSenderEntries(insertedRecords));

    if (failedAt !== -1) {
      logger.warn({ userId, inserted }, 'Sync stopped early; it will resume on the next run');
      await gmail(() => Promise.reject(results[failedAt].reason));
    }
  }

  await gmailService.markSynced(userId);
  const summary = {
    firstRun,
    pagesScanned,
    newMessages: newMessages.length,
    inserted,
    alreadyKnown,
    byStatus,
    sendersDetected,
    durationMs: Date.now() - started,
  };
  logger.info({ userId, ...summary }, 'Gmail sync finished'); // counts only, never content
  return summary;
}

export const syncService = { syncUser };