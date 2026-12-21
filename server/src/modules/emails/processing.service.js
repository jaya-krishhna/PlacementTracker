// Processing: takes queued emails oldest first, fetches each body, cleans it,
// sends it to the AI, validates the JSON, saves ONLY the validated result and
// discards the body. No Express. Never logs bodies, prompts or AI output.
import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/logger.js';
import { tryAcquire, release as releaseLock } from '../../common/utils/userLock.js';
import { aiConfig } from '../../ai/ai.config.js';
import { extractFromEmail } from '../../ai/emailExtraction.service.js';
import { AiError } from '../../ai/providers/errors.js';
import { gmailClient } from '../gmail/gmail.client.js';
import { gmailService } from '../gmail/gmail.service.js';
import { GmailError } from '../gmail/gmail.errors.js';
import { emailEventRepository as repo, MAX_ATTEMPTS } from './emailEvent.repository.js';
import { cleanEmailBody } from './processors/bodyCleaner.js';

const STALE_PROCESSING_MS = 10 * 60 * 1000;
export const DEFAULT_PROCESS_LIMIT = 20;

/** Processes one claimed email. Returns { outcome, stop? }. */
async function processOne(userId, email, mailbox) {
  const previousStatus = email.status; // queued or failed (claim returns the pre-claim doc)

  // 1) Body: fetched now, used once, never stored or logged.
  let body;
  try {
    body = cleanEmailBody(await mailbox.getMessageBody(email.gmailMessageId), aiConfig.maxBodyChars);
  } catch (err) {
    if (!(err instanceof GmailError)) {
      await repo.release(userId, email.id, previousStatus);
      throw err;
    }
    if (err.reason === 'not_found') {
      await repo.markAttemptFailed(userId, email.id, { error: 'Message no longer exists in Gmail', final: true });
      return { outcome: 'failed' };
    }
    await repo.release(userId, email.id, previousStatus);
    if (err.reason === 'invalid_grant') await gmailService.handleGmailError(userId, err); // throws 409
    return { outcome: 'released', stop: err.reason === 'rate_limited' ? 'gmail_rate_limited' : 'gmail_unavailable' };
  }

  // 2) AI extraction (the provider chain retries invalid output and switches models).
  try {
    const { result, meta } = await extractFromEmail({
      from: email.fromAddress ?? '',
      subject: email.subject ?? '',
      receivedAt: email.receivedAt,
      body,
    });
    const status = result.isJobRelated ? 'extracted' : 'ignored';
    await repo.saveExtraction(userId, email.id, { status, aiResult: result, aiMeta: meta, confidence: result.confidence });
    return { outcome: status };
  } catch (err) {
    if (!(err instanceof AiError)) {
      await repo.release(userId, email.id, previousStatus);
      throw err;
    }
    if (err.kind === 'rate_limited') {
      await repo.release(userId, email.id, previousStatus); // not an attempt: try again next run
      return { outcome: 'released', stop: 'ai_rate_limited' };
    }
    if (err.kind === 'config') {
      // Bad API key or unknown model: affects every email, so it is not this
      // email's fault. Stop the run and leave everything queued.
      await repo.release(userId, email.id, previousStatus);
      logger.warn({ userId, reason: err.message }, 'AI configuration error; processing stopped');
      return { outcome: 'released', stop: 'ai_config_error' };
    }
    await repo.markAttemptFailed(userId, email.id, { error: `AI ${err.kind}: ${err.message}`.slice(0, 500) });
    return { outcome: 'failed' };
  } finally {
    body = null; // discard
  }
}

/**
 * Runs the queue for one user. `onlyId` restricts the run to one email (reprocess).
 * Emails attempted in this run are not retried in the same run.
 */
async function run(userId, { limit = DEFAULT_PROCESS_LIMIT, onlyId = null } = {}) {
  const key = `process:${userId}`;
  if (!tryAcquire(key)) throw AppError.conflict('PROCESS_IN_PROGRESS', 'Processing is already running for this account');
  const started = Date.now();
  try {
    await repo.requeueStale(userId, new Date(Date.now() - STALE_PROCESSING_MS));
    const { refreshToken } = await gmailService.getUsableAccount(userId);
    const mailbox = gmailClient.openMailbox(refreshToken);

    const counts = { processed: 0, extracted: 0, ignored: 0, failed: 0 };
    const attempted = [];
    let stoppedReason = null;

    while (counts.processed < limit) {
      const email = await repo.claimNext(userId, { excludeIds: attempted, onlyId });
      if (!email) break;
      attempted.push(email.id);

      const { outcome, stop } = await processOne(userId, email, mailbox);
      if (outcome !== 'released') {
        counts.processed += 1;
        counts[outcome] += 1;
      }
      if (stop) {
        stoppedReason = stop;
        break;
      }
      if (onlyId) break;
    }

    const summary = {
      ...counts,
      stoppedReason,
      remainingQueued: await repo.countQueued(userId),
      durationMs: Date.now() - started,
    };
    logger.info({ userId, ...summary }, 'Email processing finished'); // counts only
    return summary;
  } finally {
    releaseLock(key);
  }
}

async function processQueued(userId, { limit } = {}) {
  return run(userId, { limit: limit ?? DEFAULT_PROCESS_LIMIT });
}

/** Clears the previous AI result and extracts this one email again, now. */
async function reprocess(userId, emailId) {
  const email = await repo.findById(userId, emailId);
  if (!email) throw AppError.notFound('EMAIL_NOT_FOUND', 'Email not found');

  const reset = await repo.resetForReprocess(userId, emailId);
  if (!reset) {
    const reasons = {
      pending_sender: 'Approve this sender first',
      queued: 'This email is already queued; run Process',
      processing: 'This email is being processed right now',
      applied: 'This email has already been applied to an application',
      ignored: 'This sender is excluded; approve it instead',
    };
    throw AppError.conflict('EMAIL_NOT_REPROCESSABLE', reasons[email.status] ?? 'This email cannot be reprocessed');
  }
  const summary = await run(userId, { limit: 1, onlyId: emailId });
  return { summary, email: await repo.findById(userId, emailId) };
}

export const processingService = { processQueued, reprocess, MAX_ATTEMPTS };