// Applying extracted emails to applications (plan section 9), plus the review
// panel's resolve action. No Express.
//
// Retry safety WITHOUT transactions (data rule 6):
//  - Each email is claimed atomically (applyClaimedAt), so two workers never
//    apply the same email at once; a user lock also serialises runs.
//  - The application is written FIRST; the email is marked `applied` LAST.
//  - Creating: the application stores createdFromEmailEventId under a unique
//    index, so a retry finds and reuses it instead of creating a duplicate.
//  - Updating: lastEmailEventId records which email last changed it, so a
//    retry sees the update already happened. The "newer than" check is part
//    of the update filter, so an older email can never overwrite a newer one.
import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/logger.js';
import { isDuplicateKeyError } from '../../common/utils/mongo.js';
import { tryAcquire, release } from '../../common/utils/userLock.js';
import { applicationRepository as apps } from '../applications/application.repository.js';
import { companyKey } from '../applications/processors/normalise.js';
import { matchEmail } from '../applications/processors/matcher.js';
import { buildCreateData, buildUpdateSet, fillEmptyFields } from '../applications/processors/fromEmail.js';
import { toApplicationResponse } from '../applications/processors/toResponse.js';
import { emailEventRepository as emails } from './emailEvent.repository.js';
import { toEmailResponse } from './email.service.js';

export const DEFAULT_APPLY_LIMIT = 50;

/** Creates the application for this email, or reuses the one a previous attempt created. */
async function createFromEmail(userId, email, extraction, overrides) {
  const existing = await apps.findByCreatedFromEmail(userId, email.id);
  if (existing) return existing;
  try {
    return await apps.create(userId, buildCreateData(email, extraction, overrides));
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err;
    return apps.findByCreatedFromEmail(userId, email.id); // lost a race with a retry: reuse
  }
}

/**
 * Applies this email to an existing application. Returns the outcome:
 * 'updated' or 'filled_only' (stale email: only empty fields are filled).
 */
async function updateFromEmail(userId, app, email, extraction, { staleOnly }) {
  if (app.lastEmailEventId && String(app.lastEmailEventId) === String(email.id)) {
    return 'updated'; // a previous attempt already applied this email
  }
  if (!staleOnly) {
    const updated = await apps.updateIfNewer(userId, app.id, buildUpdateSet(app, email, extraction), email.receivedAt);
    if (updated) return 'updated';
    // The application received a newer email in the meantime: treat as stale.
  }
  const fresh = (await apps.findById(userId, app.id)) ?? app;
  const fill = fillEmptyFields(fresh, extraction);
  if (Object.keys(fill).length > 0) await apps.update(userId, app.id, fill);
  return 'filled_only';
}

/** Matches and applies one claimed email. Returns the outcome for the summary. */
async function applyOne(userId, email) {
  const x = email.aiResult;
  const threadAppId = await emails.findThreadApplicationId(userId, email.threadId, email.id);
  const threadApplication = threadAppId ? await apps.findById(userId, threadAppId) : null;
  const key = x.company ? companyKey(x.company) : null;
  const companyApplications = key ? await apps.findByCompanyKey(userId, key) : [];

  const decision = matchEmail({ email, extraction: x, threadApplication, companyApplications });

  if (decision.decision === 'needs_review') {
    await emails.markNeedsReview(userId, email.id, {
      reviewReason: decision.reviewReason,
      candidateApplicationIds: decision.candidateIds,
    });
    return 'needs_review';
  }

  if (decision.decision === 'create') {
    const app = await createFromEmail(userId, email, x);
    await emails.markApplied(userId, email.id, { applicationId: app.id, matchMethod: 'create', applyOutcome: 'created' });
    return 'created';
  }

  const target =
    threadApplication?.id === decision.applicationId
      ? threadApplication
      : companyApplications.find((a) => a.id === decision.applicationId);
  const outcome = await updateFromEmail(userId, target, email, x, { staleOnly: decision.staleOnly });
  await emails.markApplied(userId, email.id, {
    applicationId: target.id,
    matchMethod: decision.method,
    applyOutcome: outcome,
  });
  return outcome;
}

/** POST /api/emails/apply: applies extracted emails, oldest first. */
async function applyExtracted(userId, { limit = DEFAULT_APPLY_LIMIT } = {}) {
  const key = `apply:${userId}`;
  if (!tryAcquire(key)) throw AppError.conflict('APPLY_IN_PROGRESS', 'Applying is already running for this account');
  const started = Date.now();
  const counts = { applied: 0, created: 0, updated: 0, filledOnly: 0, needsReview: 0 };
  try {
    while (counts.applied + counts.needsReview < limit) {
      const email = await emails.claimNextExtracted(userId);
      if (!email) break;
      let outcome;
      try {
        outcome = await applyOne(userId, email);
      } catch (err) {
        await emails.releaseApplyClaim(userId, email.id); // retried on the next run
        throw err;
      }
      if (outcome === 'needs_review') counts.needsReview += 1;
      else {
        counts.applied += 1;
        if (outcome === 'created') counts.created += 1;
        else if (outcome === 'updated') counts.updated += 1;
        else counts.filledOnly += 1;
      }
    }
    const summary = {
      ...counts,
      remainingExtracted: await emails.countByStatusValue(userId, 'extracted'),
      durationMs: Date.now() - started,
    };
    logger.info({ userId, ...summary }, 'Apply finished'); // counts only
    return summary;
  } finally {
    release(key);
  }
}

/**
 * PATCH /api/emails/:id/resolve for a needs_review email:
 *  - link:    apply it to the chosen application (the stale rule still applies)
 *  - create:  create a new application from it (overrides fill missing company/role/status)
 *  - dismiss: keep the email but never apply it
 */
async function resolveReview(userId, emailId, body) {
  const email = await emails.findById(userId, emailId);
  if (!email) throw AppError.notFound('EMAIL_NOT_FOUND', 'Email not found');
  if (email.status !== 'needs_review') {
    throw AppError.conflict('EMAIL_NOT_IN_REVIEW', 'Only emails that need review can be resolved');
  }
  const x = email.aiResult ?? {};

  if (body.action === 'dismiss') {
    await emails.dismissReview(userId, emailId);
    return { email: toEmailResponse(await emails.findById(userId, emailId)), application: null };
  }

  let app;
  let outcome;
  if (body.action === 'link') {
    const target = await apps.findById(userId, body.applicationId);
    if (!target) throw AppError.notFound('APPLICATION_NOT_FOUND', 'Application not found');
    const staleOnly = Boolean(target.lastEmailAt) && new Date(email.receivedAt) <= new Date(target.lastEmailAt);
    outcome = await updateFromEmail(userId, target, email, x, { staleOnly });
    app = await apps.findById(userId, target.id);
  } else {
    const overrides = { companyName: body.companyName, status: body.status, ...('role' in body ? { role: body.role } : {}) };
    if (!(overrides.companyName ?? x.company)) {
      throw AppError.badRequest('COMPANY_REQUIRED', 'This email has no company; provide companyName', [
        { path: 'body.companyName', message: 'Required for this email' },
      ]);
    }
    if (!(overrides.status ?? x.suggestedStatus)) {
      throw AppError.badRequest('STATUS_REQUIRED', 'This email has no status; provide status', [
        { path: 'body.status', message: 'Required for this email' },
      ]);
    }
    app = await createFromEmail(userId, email, x, overrides);
    outcome = 'created';
  }

  await emails.markApplied(userId, emailId, { applicationId: app.id, matchMethod: 'manual', applyOutcome: outcome });
  return {
    email: toEmailResponse(await emails.findById(userId, emailId)),
    application: toApplicationResponse(app),
  };
}

export const applyService = { applyExtracted, resolveReview };