// Pure matcher (plan section 9). Decides whether an extracted email creates an
// application, updates one, or needs review. No I/O: the caller passes in the
// thread's application (if any) and the user's applications with the same
// company key. Rules are evaluated top to bottom.
//
// Why not the sender? Many companies send from shared platforms (Workday,
// Greenhouse, Lever), so the sender domain is not the company. The sender only
// decides whether an email is trusted; matching uses the AI's company and role.
import { companyKey, roleKey } from './normalise.js';
import { employmentTypesConflict } from './employmentType.js';
import { isTerminal } from './statusRules.js';

export const REVIEW_REASONS = Object.freeze({
  MISSING_STATUS_OR_COMPANY: 'missing_status_or_company',
  MULTIPLE_ROLE_MATCHES: 'multiple_role_matches',
  MULTIPLE_OPEN: 'multiple_open_applications',
  ONLY_CLOSED: 'only_closed_applications',
  EMPLOYMENT_TYPE_CONFLICT: 'employment_type_conflict',
  TERMINAL: 'terminal_application',
});

/** Role key for an extraction: coreRole first, falling back to role. */
export function emailRoleKey(extraction) {
  return roleKey(extraction.coreRole) ?? roleKey(extraction.role);
}

const review = (reviewReason, candidates = []) => ({
  decision: 'needs_review',
  reviewReason,
  candidateIds: candidates.map((a) => a.id),
});

/**
 * @param {object} input
 * @param {{ receivedAt: Date }} input.email
 * @param {object} input.extraction       validated AI result
 * @param {object|null} input.threadApplication  application already linked to this email's thread
 * @param {object[]} input.companyApplications   user's applications with the same companyKey
 * @returns {{decision:'create', method:'create'}
 *          |{decision:'update', method:string, applicationId:string, staleOnly:boolean}
 *          |{decision:'needs_review', reviewReason:string, candidateIds:string[]}}
 */
export function matchEmail({ email, extraction, threadApplication = null, companyApplications = [] }) {
  // 1. Nothing to act on without a status and a company.
  if (!extraction.suggestedStatus || !extraction.company || !companyKey(extraction.company)) {
    return review(REVIEW_REASONS.MISSING_STATUS_OR_COMPANY);
  }

  let target = null;
  let method = null;

  // 2. Thread match: a reply in a thread already linked to an application.
  if (threadApplication) {
    target = threadApplication;
    method = 'thread';
  } else {
    // 3. Same company (open AND closed applications). None -> create.
    if (companyApplications.length === 0) return { decision: 'create', method: 'create' };

    const key = emailRoleKey(extraction);
    if (key) {
      // 4. Email has a role: keep equal role keys.
      const sameRole = companyApplications.filter((a) => a.roleKey === key);
      if (sameRole.length === 0) return { decision: 'create', method: 'create' }; // different role, same company
      if (sameRole.length > 1) return review(REVIEW_REASONS.MULTIPLE_ROLE_MATCHES, sameRole);
      target = sameRole[0];
      method = 'company_role';
    } else {
      // 5. Email has no role: rely on there being exactly one open application.
      const open = companyApplications.filter((a) => !isTerminal(a.status));
      if (open.length > 1) return review(REVIEW_REASONS.MULTIPLE_OPEN, open);
      if (open.length === 0) return review(REVIEW_REASONS.ONLY_CLOSED, companyApplications);
      target = open[0];
      method = 'single_open';
    }
  }

  // 6. Internship vs full-time never merge. "unknown" never blocks.
  if (employmentTypesConflict(extraction.employmentType, target.employmentType)) {
    return review(REVIEW_REASONS.EMPLOYMENT_TYPE_CONFLICT, [target]);
  }

  // 7. Stale: an email not newer than the last applied one only fills empty fields.
  const lastEmailAt = target.lastEmailAt ? new Date(target.lastEmailAt).getTime() : null;
  if (lastEmailAt !== null && new Date(email.receivedAt).getTime() <= lastEmailAt) {
    return { decision: 'update', method, applicationId: target.id, staleOnly: true };
  }

  // 8. A closed application is never reopened automatically.
  if (isTerminal(target.status)) return review(REVIEW_REASONS.TERMINAL, [target]);

  return { decision: 'update', method, applicationId: target.id, staleOnly: false };
}