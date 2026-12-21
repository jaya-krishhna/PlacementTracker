import { describe, it, expect } from 'vitest';
import { buildCreateData, buildUpdateSet, fillEmptyFields } from '../../src/modules/applications/processors/fromEmail.js';

const email = { id: 'e1', receivedAt: new Date('2026-03-10T05:00:00Z') };
const x = (over = {}) => ({
  isJobRelated: true,
  emailType: 'INTERVIEW',
  company: 'Stripe, Inc.',
  role: 'Software Engineer Intern',
  coreRole: 'Software Engineer',
  employmentType: 'internship',
  suggestedStatus: 'INTERVIEW',
  stageDetail: 'Round 1 - Technical',
  nextAt: '2026-03-20T15:00:00+05:30',
  nextAtHasTime: true,
  nextType: 'interview',
  actionRequired: true,
  actionNote: 'Confirm the slot',
  rejectionReason: null,
  location: 'Bengaluru',
  summary: 'Stripe invited you to a technical interview.',
  confidence: 0.9,
  ...over,
});
const app = (over = {}) => ({
  id: 'a1',
  status: 'APPLIED',
  role: 'Software Engineer',
  location: null,
  employmentType: 'unknown',
  stageDetail: 'old stage',
  nextAt: new Date('2026-03-12T00:00:00Z'),
  notes: 'my notes',
  packageLpa: 12,
  jobLink: 'https://x',
  mode: 'Referral',
  ...over,
});

describe('buildCreateData', () => {
  it('creates from the email: company, role, status, applied date = email date, mode Unknown, source email', () => {
    const d = buildCreateData(email, x());
    expect(d).toMatchObject({
      companyName: 'Stripe, Inc.',
      companyKey: 'stripe',
      role: 'Software Engineer Intern',
      roleKey: 'engineer software', // from coreRole
      employmentType: 'internship',
      status: 'INTERVIEW',
      mode: 'Unknown',
      source: 'email',
      lastEmailSummary: 'Stripe invited you to a technical interview.',
      lastEmailEventId: 'e1',
      createdFromEmailEventId: 'e1',
      nextAtHasTime: true,
    });
    expect(d.appliedDate).toEqual(email.receivedAt);
    expect(d.lastEmailAt).toEqual(email.receivedAt);
    expect(d.nextAt.toISOString()).toBe('2026-03-20T09:30:00.000Z');
    expect(d).not.toHaveProperty('notes');
    expect(d).not.toHaveProperty('packageLpa');
  });

  it('a terminal status clears dates and action; REJECTED stores the reason', () => {
    const d = buildCreateData(email, x({ suggestedStatus: 'REJECTED', rejectionReason: 'Position filled' }));
    expect(d).toMatchObject({ nextAt: null, actionRequired: false, actionNote: null, rejectionReason: 'Position filled' });
  });

  it('review-panel overrides fill a missing company and status', () => {
    const d = buildCreateData(email, x({ company: null, suggestedStatus: null }), { companyName: 'Acme', status: 'APPLIED', role: 'Analyst' });
    expect(d).toMatchObject({ companyName: 'Acme', companyKey: 'acme', status: 'APPLIED', role: 'Analyst', roleKey: 'analyst' });
  });
});

describe('buildUpdateSet', () => {
  it('sets status, stage, deadline, action and last-email fields; never touches manual fields', () => {
    const set = buildUpdateSet(app(), email, x());
    expect(set).toMatchObject({
      status: 'INTERVIEW',
      stageDetail: 'Round 1 - Technical',
      nextAtHasTime: true,
      nextType: 'interview',
      actionRequired: true,
      actionNote: 'Confirm the slot',
      lastEmailSummary: 'Stripe invited you to a technical interview.',
      lastEmailEventId: 'e1',
      location: 'Bengaluru', // was empty: filled
      employmentType: 'internship', // was unknown: filled
    });
    for (const k of ['notes', 'packageLpa', 'jobLink', 'mode', 'role', 'companyName']) expect(set).not.toHaveProperty(k);
  });

  it('a new status without a new date clears the old date and stage', () => {
    const set = buildUpdateSet(app(), email, x({ suggestedStatus: 'TEST', nextAt: null, stageDetail: null }));
    expect(set).toMatchObject({ status: 'TEST', nextAt: null, nextAtHasTime: false, nextType: null, stageDetail: null });
  });

  it('the same status without a date keeps the existing date and stage', () => {
    const set = buildUpdateSet(app({ status: 'INTERVIEW' }), email, x({ nextAt: null, stageDetail: null }));
    expect(set).not.toHaveProperty('nextAt');
    expect(set).not.toHaveProperty('stageDetail');
  });

  it('a terminal status clears dates and actionRequired; REJECTED stores the reason', () => {
    const set = buildUpdateSet(app(), email, x({ suggestedStatus: 'REJECTED', rejectionReason: 'Not a fit' }));
    expect(set).toMatchObject({ status: 'REJECTED', nextAt: null, actionRequired: false, actionNote: null, rejectionReason: 'Not a fit' });
  });
});

describe('fillEmptyFields', () => {
  it('only fills what is empty', () => {
    expect(fillEmptyFields(app({ role: null }), x())).toMatchObject({ role: 'Software Engineer Intern', roleKey: 'engineer software', location: 'Bengaluru', employmentType: 'internship' });
    expect(fillEmptyFields(app({ location: 'Pune', employmentType: 'full_time' }), x())).toEqual({});
  });
});