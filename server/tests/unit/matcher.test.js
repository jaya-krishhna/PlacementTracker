// Table-driven tests for the pure matcher: every rule of plan section 9, and their order.
import { describe, it, expect } from 'vitest';
import { matchEmail, REVIEW_REASONS } from '../../src/modules/applications/processors/matcher.js';
import { roleKey } from '../../src/modules/applications/processors/normalise.js';

const T0 = new Date('2026-03-01T00:00:00Z');
const T1 = new Date('2026-03-05T00:00:00Z');
const T2 = new Date('2026-03-10T00:00:00Z');

const x = (over = {}) => ({
  company: 'Stripe, Inc.',
  role: 'Software Engineer Intern',
  coreRole: 'Software Engineer',
  employmentType: 'unknown',
  suggestedStatus: 'INTERVIEW',
  ...over,
});
const app = (id, over = {}) => ({
  id,
  status: 'APPLIED',
  roleKey: roleKey('Software Engineer'),
  employmentType: 'unknown',
  lastEmailAt: T0,
  ...over,
});
const email = { receivedAt: T2 };

const cases = [
  // ---- Rule 1
  ['1: no status -> review', { extraction: x({ suggestedStatus: null }), companyApplications: [app('a')] }, { decision: 'needs_review', reviewReason: REVIEW_REASONS.MISSING_STATUS_OR_COMPANY }],
  ['1: no company -> review', { extraction: x({ company: null }) }, { decision: 'needs_review', reviewReason: REVIEW_REASONS.MISSING_STATUS_OR_COMPANY }],
  ['1: punctuation-only company -> review', { extraction: x({ company: ' ., ' }) }, { decision: 'needs_review', reviewReason: REVIEW_REASONS.MISSING_STATUS_OR_COMPANY }],
  ['1 beats 2: missing status with a thread match still -> review', { extraction: x({ suggestedStatus: null }), threadApplication: app('t') }, { decision: 'needs_review', reviewReason: REVIEW_REASONS.MISSING_STATUS_OR_COMPANY }],

  // ---- Rule 2
  ['2: thread match wins over company/role', { extraction: x({ coreRole: 'Data Scientist', role: 'Data Scientist' }), threadApplication: app('t'), companyApplications: [app('a')] }, { decision: 'update', method: 'thread', applicationId: 't', staleOnly: false }],

  // ---- Rule 3
  ['3: no application at this company -> create', { extraction: x(), companyApplications: [] }, { decision: 'create', method: 'create' }],

  // ---- Rule 4
  ['4: one same-role application -> update', { extraction: x(), companyApplications: [app('a'), app('b', { roleKey: roleKey('Data Scientist') })] }, { decision: 'update', method: 'company_role', applicationId: 'a', staleOnly: false }],
  ['4: "Software Engineer, Intern" matches "Software Engineer"', { extraction: x({ coreRole: null, role: 'Software Engineer, Intern' }), companyApplications: [app('a')] }, { decision: 'update', applicationId: 'a' }],
  ['4: two same-role applications -> review', { extraction: x(), companyApplications: [app('a'), app('b')] }, { decision: 'needs_review', reviewReason: REVIEW_REASONS.MULTIPLE_ROLE_MATCHES, candidateIds: ['a', 'b'] }],
  ['4: different role at the same company -> create', { extraction: x({ coreRole: 'Data Scientist', role: 'Data Scientist' }), companyApplications: [app('a')] }, { decision: 'create' }],
  ['4: same role matches a CLOSED application too (then rule 8)', { extraction: x(), companyApplications: [app('a', { status: 'REJECTED' })] }, { decision: 'needs_review', reviewReason: REVIEW_REASONS.TERMINAL, candidateIds: ['a'] }],

  // ---- Rule 5 (email without a role)
  ['5: no role, one open application -> update', { extraction: x({ role: null, coreRole: null }), companyApplications: [app('a'), app('c', { status: 'REJECTED' })] }, { decision: 'update', method: 'single_open', applicationId: 'a' }],
  ['5: no role, several open -> review', { extraction: x({ role: null, coreRole: null }), companyApplications: [app('a'), app('b', { roleKey: 'x' })] }, { decision: 'needs_review', reviewReason: REVIEW_REASONS.MULTIPLE_OPEN, candidateIds: ['a', 'b'] }],
  ['5: no role, only closed -> review', { extraction: x({ role: null, coreRole: null }), companyApplications: [app('a', { status: 'WITHDRAWN' })] }, { decision: 'needs_review', reviewReason: REVIEW_REASONS.ONLY_CLOSED }],
  ['5: role with only noise words counts as no role', { extraction: x({ role: 'Summer Intern 2027', coreRole: null }), companyApplications: [app('a')] }, { decision: 'update', method: 'single_open' }],

  // ---- Rule 6
  ['6: internship vs full_time -> review', { extraction: x({ employmentType: 'internship' }), companyApplications: [app('a', { employmentType: 'full_time' })] }, { decision: 'needs_review', reviewReason: REVIEW_REASONS.EMPLOYMENT_TYPE_CONFLICT, candidateIds: ['a'] }],
  ['6: unknown never blocks', { extraction: x({ employmentType: 'internship' }), companyApplications: [app('a', { employmentType: 'unknown' })] }, { decision: 'update' }],
  ['6 applies to thread matches too', { extraction: x({ employmentType: 'full_time' }), threadApplication: app('t', { employmentType: 'internship' }) }, { decision: 'needs_review', reviewReason: REVIEW_REASONS.EMPLOYMENT_TYPE_CONFLICT }],
  ['6 beats 7: conflict on a stale email -> review', { email: { receivedAt: T0 }, extraction: x({ employmentType: 'internship' }), companyApplications: [app('a', { employmentType: 'full_time', lastEmailAt: T1 })] }, { decision: 'needs_review', reviewReason: REVIEW_REASONS.EMPLOYMENT_TYPE_CONFLICT }],

  // ---- Rule 7
  ['7: older email -> fill empty fields only', { email: { receivedAt: T0 }, extraction: x(), companyApplications: [app('a', { lastEmailAt: T1 })] }, { decision: 'update', applicationId: 'a', staleOnly: true }],
  ['7: same timestamp counts as not newer', { email: { receivedAt: T1 }, extraction: x(), companyApplications: [app('a', { lastEmailAt: T1 })] }, { decision: 'update', staleOnly: true }],
  ['7: manual application (no lastEmailAt) is never stale', { email: { receivedAt: T0 }, extraction: x(), companyApplications: [app('a', { lastEmailAt: null })] }, { decision: 'update', staleOnly: false }],
  ['7 beats 8: stale email to a closed application fills only, no review', { email: { receivedAt: T0 }, extraction: x(), companyApplications: [app('a', { status: 'REJECTED', lastEmailAt: T1 })] }, { decision: 'update', staleOnly: true }],

  // ---- Rule 8
  ['8: newer email to a closed application -> review', { extraction: x(), companyApplications: [app('a', { status: 'ACCEPTED' })] }, { decision: 'needs_review', reviewReason: REVIEW_REASONS.TERMINAL }],
  ['8 applies to thread matches too', { extraction: x(), threadApplication: app('t', { status: 'WITHDRAWN' }) }, { decision: 'needs_review', reviewReason: REVIEW_REASONS.TERMINAL }],
];

describe('matchEmail', () => {
  it.each(cases)('%s', (_name, input, expected) => {
    expect(matchEmail({ email, threadApplication: null, companyApplications: [], ...input })).toMatchObject(expected);
  });

  it('never uses the sender to choose an application', () => {
    const out = matchEmail({
      email: { receivedAt: T2, fromDomain: 'myworkday.com', fromAddress: 'noreply@myworkday.com' },
      extraction: x(),
      companyApplications: [app('a')],
    });
    expect(out).toMatchObject({ decision: 'update', applicationId: 'a' });
  });
});