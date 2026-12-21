// Phase 6 against a real MongoDB. Extracted emails are inserted directly (no
// Gmail, no AI), so this covers matching, applying, review and retry safety.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { EmailEvent } from '../../src/modules/emails/emailEvent.model.js';
import { Application } from '../../src/modules/applications/application.model.js';
import { startTestDb, stopTestDb, clearCollections } from '../helpers/testDb.js';

const PASSWORD = 'correct-horse-battery';
let app;
let userSeq = 0;
let msgSeq = 0;

const day = (n) => new Date(Date.UTC(2026, 2, n, 6, 0, 0)); // 2026-03-n 06:00Z

function ai(over = {}) {
  return {
    isJobRelated: true,
    emailType: 'CONFIRMATION',
    company: 'Stripe',
    role: 'Software Engineer',
    coreRole: 'Software Engineer',
    employmentType: 'unknown',
    suggestedStatus: 'APPLIED',
    stageDetail: null,
    nextAt: null,
    nextAtHasTime: false,
    nextType: null,
    actionRequired: false,
    actionNote: null,
    rejectionReason: null,
    location: null,
    summary: 'Application received.',
    confidence: 0.9,
    ...over,
  };
}

async function login() {
  userSeq += 1;
  const email = `apply-user-${userSeq}@example.com`;
  await request(app).post('/api/auth/register').send({ email, password: PASSWORD }).expect(201);
  const res = await request(app).post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
  return { auth: { Authorization: `Bearer ${res.body.accessToken}` }, userId: res.body.user.id };
}

/** Inserts an `extracted` email with the given AI result. */
async function extracted(userId, aiOver = {}, { receivedAt = day(1), threadId } = {}) {
  msgSeq += 1;
  const doc = await EmailEvent.create({
    userId,
    gmailMessageId: `msg-${msgSeq}`,
    threadId: threadId ?? `thread-${msgSeq}`,
    fromAddress: 'noreply@myworkday.com', // a shared platform: must never decide the match
    fromDomain: 'myworkday.com',
    subject: 'Update',
    receivedAt,
    status: 'extracted',
    aiResult: ai(aiOver),
    aiMeta: { provider: 'fake', model: 'm', promptVersion: 'extract-v1', extractedAt: new Date() },
    confidence: 0.9,
  });
  return String(doc._id);
}

const applyRun = (auth, body = {}) => request(app).post('/api/emails/apply').set(auth).send(body);
const emailDoc = (id) => EmailEvent.findById(id).lean();
const apps = async (auth) => (await request(app).get('/api/applications?sort=appliedDate').set(auth)).body.items;
const manualApp = (auth, body) =>
  request(app).post('/api/applications').set(auth).send({ appliedDate: '2026-02-01', status: 'APPLIED', ...body }).expect(201);

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(async () => {
  app = createApp();
  await clearCollections();
});

describe('create and update', () => {
  it('a confirmation email creates an application', async () => {
    const { auth, userId } = await login();
    const id = await extracted(userId, { summary: 'Stripe received your application.' }, { receivedAt: day(2) });

    const res = await applyRun(auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ applied: 1, created: 1, updated: 0, needsReview: 0, remainingExtracted: 0 });

    const [a] = await apps(auth);
    expect(a).toMatchObject({
      companyName: 'Stripe',
      role: 'Software Engineer',
      status: 'APPLIED',
      source: 'email',
      mode: 'Unknown',
      appliedDate: day(2).toISOString(),
      lastEmailSummary: 'Stripe received your application.',
      createdFromEmailEventId: id,
    });
    expect(await emailDoc(id)).toMatchObject({ status: 'applied', matchMethod: 'create', applyOutcome: 'created' });
    expect(String((await emailDoc(id)).applicationId)).toBe(a.id);
  });

  it('a later rejection for the same company and role updates the same application', async () => {
    const { auth, userId } = await login();
    await extracted(userId, {}, { receivedAt: day(1) });
    await extracted(userId, { emailType: 'INTERVIEW', suggestedStatus: 'INTERVIEW', nextAt: '2026-03-12T10:00:00+05:30', nextAtHasTime: true, actionRequired: true }, { receivedAt: day(3) });
    await extracted(userId, { emailType: 'REJECTION', suggestedStatus: 'REJECTED', rejectionReason: 'Position filled', summary: 'Rejected.' }, { receivedAt: day(5) });

    const res = await applyRun(auth);
    expect(res.body).toMatchObject({ applied: 3, created: 1, updated: 2 });
    const list = await apps(auth);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      status: 'REJECTED',
      rejectionReason: 'Position filled',
      nextAt: null, // terminal clears dates
      actionRequired: false,
      lastEmailSummary: 'Rejected.',
      lastEmailAt: day(5).toISOString(),
    });
  });

  it('"Software Engineer" and "Software Engineer, Intern" at one company resolve to one application', async () => {
    const { auth, userId } = await login();
    await extracted(userId, { role: 'Software Engineer', coreRole: null, company: 'Stripe, Inc.' }, { receivedAt: day(1) });
    await extracted(userId, { role: 'Software Engineer, Intern', coreRole: null, company: 'Stripe', suggestedStatus: 'TEST' }, { receivedAt: day(2) });
    await extracted(userId, { role: 'Summer 2027 Intern - Software Engineer', coreRole: null, suggestedStatus: 'INTERVIEW' }, { receivedAt: day(3) });
    await applyRun(auth).expect(200);
    const list = await apps(auth);
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe('INTERVIEW');
  });

  it('a different role at the same company creates a second application', async () => {
    const { auth, userId } = await login();
    await extracted(userId, { role: 'Software Engineer', coreRole: 'Software Engineer' }, { receivedAt: day(1) });
    await extracted(userId, { role: 'Data Scientist', coreRole: 'Data Scientist' }, { receivedAt: day(2) });
    expect((await applyRun(auth)).body.created).toBe(2);
  });

  it('an older email never overwrites a newer state (fills empty fields only)', async () => {
    const { auth, userId } = await login();
    await extracted(userId, { suggestedStatus: 'INTERVIEW', stageDetail: 'Round 2' }, { receivedAt: day(10) });
    await applyRun(auth).expect(200);

    const older = await extracted(userId, { suggestedStatus: 'APPLIED', location: 'Bengaluru' }, { receivedAt: day(2) });
    const res = await applyRun(auth);
    expect(res.body).toMatchObject({ applied: 1, filledOnly: 1, updated: 0 });
    const [a] = await apps(auth);
    expect(a).toMatchObject({ status: 'INTERVIEW', stageDetail: 'Round 2', location: 'Bengaluru', lastEmailAt: day(10).toISOString() });
    expect(await emailDoc(older)).toMatchObject({ status: 'applied', applyOutcome: 'filled_only' });
  });

  it('never overwrites manual notes, package, job link or mode', async () => {
    const { auth, userId } = await login();
    await manualApp(auth, { companyName: 'Stripe', role: 'Software Engineer', notes: 'Ask about team', packageLpa: 18, jobLink: 'https://stripe.com/jobs/1', mode: 'Referral' });
    await extracted(userId, { suggestedStatus: 'SCREENING' }, { receivedAt: day(4) });
    expect((await applyRun(auth)).body.updated).toBe(1);
    const [a] = await apps(auth);
    expect(a).toMatchObject({ status: 'SCREENING', notes: 'Ask about team', packageLpa: 18, jobLink: 'https://stripe.com/jobs/1', mode: 'Referral', source: 'manual' });
  });

  it('a reply in the same thread follows the thread, even if the AI words the role differently', async () => {
    const { auth, userId } = await login();
    await extracted(userId, {}, { receivedAt: day(1), threadId: 'T-1' });
    await applyRun(auth).expect(200);
    const reply = await extracted(userId, { role: 'SDE', coreRole: 'SDE', suggestedStatus: 'INTERVIEW' }, { receivedAt: day(3), threadId: 'T-1' });
    expect((await applyRun(auth)).body.updated).toBe(1);
    expect(await apps(auth)).toHaveLength(1);
    expect((await emailDoc(reply)).matchMethod).toBe('thread');
  });

  it('applies oldest first and respects the limit', async () => {
    const { auth, userId } = await login();
    await extracted(userId, { suggestedStatus: 'INTERVIEW' }, { receivedAt: day(5) });
    const oldest = await extracted(userId, { suggestedStatus: 'APPLIED' }, { receivedAt: day(1) });
    const res = await applyRun(auth, { limit: 1 });
    expect(res.body).toMatchObject({ applied: 1, remainingExtracted: 1 });
    expect((await emailDoc(oldest)).status).toBe('applied');
  });

  it('feeds the dashboard: email deadlines appear as upcoming', async () => {
    const { auth, userId } = await login();
    const soon = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
    await extracted(userId, { suggestedStatus: 'TEST', nextAt: soon, nextAtHasTime: true, nextType: 'assessment deadline', actionRequired: true }, { receivedAt: new Date() });
    await applyRun(auth).expect(200);
    const dash = (await request(app).get('/api/dashboard/summary').set(auth)).body;
    expect(dash.byStatus.TEST).toBe(1);
    expect(dash.actionRequired).toBe(1);
    expect(dash.upcomingDeadlines[0]).toMatchObject({ companyName: 'Stripe', nextType: 'assessment deadline' });
  });
});

describe('needs_review', () => {
  it('ambiguous matches land in needs_review with candidates; resolve "link" applies to the chosen one', async () => {
    const { auth, userId } = await login();
    const a1 = (await manualApp(auth, { companyName: 'Stripe', role: 'Software Engineer', location: 'Bengaluru' })).body.application;
    await manualApp(auth, { companyName: 'Stripe', role: 'Software Engineer', location: 'Dublin' });
    const id = await extracted(userId, { suggestedStatus: 'INTERVIEW' }, { receivedAt: day(4) });

    const res = await applyRun(auth);
    expect(res.body).toMatchObject({ applied: 0, needsReview: 1 });
    const e = await emailDoc(id);
    expect(e).toMatchObject({ status: 'needs_review', reviewReason: 'multiple_role_matches' });
    expect(e.candidateApplicationIds).toHaveLength(2);

    const resolved = await request(app).patch(`/api/emails/${id}/resolve`).set(auth).send({ action: 'link', applicationId: a1.id });
    expect(resolved.status).toBe(200);
    expect(resolved.body.email).toMatchObject({ status: 'applied', matchMethod: 'manual', applicationId: a1.id, reviewReason: null, candidateApplicationIds: [] });
    expect(resolved.body.application).toMatchObject({ id: a1.id, status: 'INTERVIEW' });
  });

  it.each([
    ['missing company', { company: null }, 'missing_status_or_company'],
    ['missing status', { suggestedStatus: null }, 'missing_status_or_company'],
  ])('%s -> needs_review', async (_n, over, reason) => {
    const { auth, userId } = await login();
    const id = await extracted(userId, over);
    await applyRun(auth).expect(200);
    expect(await emailDoc(id)).toMatchObject({ status: 'needs_review', reviewReason: reason });
  });

  it('internship vs full-time never merges', async () => {
    const { auth, userId } = await login();
    await manualApp(auth, { companyName: 'Stripe', role: 'Software Engineer', employmentType: 'full_time' });
    const id = await extracted(userId, { employmentType: 'internship' }, { receivedAt: day(3) });
    await applyRun(auth).expect(200);
    expect(await emailDoc(id)).toMatchObject({ status: 'needs_review', reviewReason: 'employment_type_conflict' });
  });

  it('a closed application is not reopened; resolve "dismiss" keeps the email out', async () => {
    const { auth, userId } = await login();
    await manualApp(auth, { companyName: 'Stripe', role: 'Software Engineer', status: 'REJECTED' });
    const id = await extracted(userId, { suggestedStatus: 'INTERVIEW' }, { receivedAt: day(3) });
    await applyRun(auth).expect(200);
    expect(await emailDoc(id)).toMatchObject({ status: 'needs_review', reviewReason: 'terminal_application' });

    const res = await request(app).patch(`/api/emails/${id}/resolve`).set(auth).send({ action: 'dismiss' });
    expect(res.body).toMatchObject({ application: null, email: { status: 'ignored', reviewReason: 'dismissed' } });
    expect((await apps(auth))[0].status).toBe('REJECTED');
  });

  it('resolve "create" needs a company when the AI found none, then creates', async () => {
    const { auth, userId } = await login();
    const id = await extracted(userId, { company: null, suggestedStatus: null });
    await applyRun(auth).expect(200);

    const missing = await request(app).patch(`/api/emails/${id}/resolve`).set(auth).send({ action: 'create' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('COMPANY_REQUIRED');

    const res = await request(app).patch(`/api/emails/${id}/resolve`).set(auth).send({ action: 'create', companyName: 'Acme Corp', status: 'APPLIED' });
    expect(res.status).toBe(200);
    expect(res.body.application).toMatchObject({ companyName: 'Acme Corp', status: 'APPLIED', source: 'email', createdFromEmailEventId: id });
    expect(res.body.email).toMatchObject({ status: 'applied', applyOutcome: 'created' });
  });

  it('resolve refuses emails not in review, and other users\' applications', async () => {
    const { auth, userId } = await login();
    const id = await extracted(userId);
    expect((await request(app).patch(`/api/emails/${id}/resolve`).set(auth).send({ action: 'dismiss' })).status).toBe(409);

    await manualApp(auth, { companyName: 'Stripe', role: 'Software Engineer' });
    await manualApp(auth, { companyName: 'Stripe', role: 'Software Engineer' });
    await applyRun(auth).expect(200); // -> needs_review
    const other = await login();
    const theirs = (await manualApp(other.auth, { companyName: 'Other' })).body.application;
    const res = await request(app).patch(`/api/emails/${id}/resolve`).set(auth).send({ action: 'link', applicationId: theirs.id });
    expect(res.status).toBe(404);
  });
});

describe('retry safety and concurrency', () => {
  it('a crash after creating the application: the retry reuses it (no duplicate)', async () => {
    const { auth, userId } = await login();
    const id = await extracted(userId);
    // Simulate: application written, but the email was never marked applied.
    await Application.create({
      userId,
      companyName: 'Stripe',
      companyKey: 'stripe',
      role: 'Software Engineer',
      roleKey: 'engineer software',
      appliedDate: day(1),
      status: 'APPLIED',
      source: 'email',
      createdFromEmailEventId: id,
      lastEmailEventId: id,
      lastEmailAt: day(1),
    });
    const res = await applyRun(auth);
    expect(res.body.applied).toBe(1);
    expect(await Application.countDocuments({ userId })).toBe(1);
    expect((await emailDoc(id)).status).toBe('applied');
  });

  it('the unique index blocks a second application from the same email', async () => {
    const { userId } = await login();
    const id = await extracted(userId);
    const base = { userId, companyName: 'X', companyKey: 'x', appliedDate: day(1), status: 'APPLIED', createdFromEmailEventId: id };
    await Application.create(base);
    await expect(Application.create(base)).rejects.toMatchObject({ code: 11000 });
    // ...while any number of manual applications (null) are fine
    await Application.create({ ...base, createdFromEmailEventId: null });
    await Application.create({ ...base, createdFromEmailEventId: null });
  });

  it('a crash after updating: the retry does not apply the update twice', async () => {
    const { auth, userId } = await login();
    const a = (await manualApp(auth, { companyName: 'Stripe', role: 'Software Engineer' })).body.application;
    const id = await extracted(userId, { suggestedStatus: 'INTERVIEW', summary: 'From the email.' }, { receivedAt: day(3) });
    // Simulate: the update landed (lastEmailEventId = this email), then a crash.
    await Application.updateOne({ _id: a.id }, { $set: { status: 'INTERVIEW', lastEmailEventId: id, lastEmailAt: day(3), lastEmailSummary: 'already applied' } });
    const res = await applyRun(auth);
    expect(res.body).toMatchObject({ applied: 1, updated: 1 });
    const [after] = await apps(auth);
    expect(after.lastEmailSummary).toBe('already applied'); // not rewritten
    expect((await emailDoc(id)).status).toBe('applied');
  });

  it('an email claimed by another worker is skipped; a stale claim is taken over', async () => {
    const { auth, userId } = await login();
    const fresh = await extracted(userId, {}, { receivedAt: day(1) });
    const stale = await extracted(userId, { role: 'Data Scientist', coreRole: 'Data Scientist' }, { receivedAt: day(2) });
    await EmailEvent.updateOne({ _id: fresh }, { $set: { applyClaimedAt: new Date() } });
    await EmailEvent.updateOne({ _id: stale }, { $set: { applyClaimedAt: new Date(Date.now() - 10 * 60 * 1000) } });
    const res = await applyRun(auth);
    expect(res.body.applied).toBe(1);
    expect((await emailDoc(fresh)).status).toBe('extracted');
    expect((await emailDoc(stale)).status).toBe('applied');
  });

  it('only one apply run at a time per user', async () => {
    const { auth, userId } = await login();
    for (let i = 1; i <= 15; i += 1) await extracted(userId, { company: `Company ${i}` }, { receivedAt: day(i) });
    const [r1, r2] = await Promise.all([applyRun(auth), applyRun(auth)]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect((r1.status === 409 ? r1 : r2).body.error.code).toBe('APPLY_IN_PROGRESS');
    expect(await Application.countDocuments({ userId })).toBe(15);
  });
});

describe('data rules and isolation', () => {
  it('deleting an application unlinks its emails and drops it from review candidates', async () => {
    const { auth, userId } = await login();
    const applied = await extracted(userId, {}, { receivedAt: day(1) });
    await applyRun(auth).expect(200);
    const appId = String((await emailDoc(applied)).applicationId);

    await manualApp(auth, { companyName: 'Stripe', role: 'Software Engineer' });
    const review = await extracted(userId, { suggestedStatus: 'TEST' }, { receivedAt: day(3) });
    await applyRun(auth).expect(200);
    expect((await emailDoc(review)).candidateApplicationIds.map(String)).toContain(appId);

    await request(app).delete(`/api/applications/${appId}`).set(auth).expect(204);
    expect((await emailDoc(applied)).applicationId).toBeNull();
    expect((await emailDoc(review)).candidateApplicationIds.map(String)).not.toContain(appId);
  });

  it("one user's emails never match another user's applications", async () => {
    const alice = await login();
    await manualApp(alice.auth, { companyName: 'Stripe', role: 'Software Engineer' });
    const bob = await login();
    await extracted(bob.userId);
    expect((await applyRun(bob.auth)).body.created).toBe(1);
    expect(await apps(alice.auth)).toHaveLength(1);
    expect(await apps(bob.auth)).toHaveLength(1);
  });
});