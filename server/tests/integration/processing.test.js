// Phase 5 against a real MongoDB: Gmail is mocked (bodies included) and the AI
// is FakeProvider, so every rule of the processing service runs for real.
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { inspect } from 'node:util';
import { AiError } from '../../src/ai/providers/errors.js';

const BODY_MARKER = 'ZEBRA-BODY-MARKER-7731';

const fake = vi.hoisted(() => ({
  labels: new Map(),
  messages: [], // newest first
  bodies: new Map(), // id -> { plain, html } | Error
  bodyCalls: 0,
}));

vi.mock('../../src/modules/gmail/gmail.client.js', async () => {
  const { GmailError } = await import('../../src/modules/gmail/gmail.errors.js');
const { AiError } = await import('../../src/ai/providers/errors.js');
  const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
  const getLabel = async (id) => {
    const l = fake.labels.get(id);
    if (!l) throw new GmailError('not_found');
    return l;
  };
  return {
    GMAIL_READONLY_SCOPE: SCOPE,
    extractBodyParts: () => ({ plain: '', html: '' }),
    gmailClient: {
      buildAuthUrl: (state) => `https://accounts.google.com/o/oauth2/v2/auth?state=${encodeURIComponent(state)}`,
      exchangeCode: async () => ({ refreshToken: '1//rt', scopes: [SCOPE] }),
      getProfileEmail: async () => 'student@gmail.com',
      listLabels: async () => [...fake.labels.values()],
      getLabel: async (_rt, id) => getLabel(id),
      revokeToken: async () => {},
      openMailbox: () => ({
        getLabel,
        async listMessageIds() {
          return { messages: fake.messages.map(({ id, threadId }) => ({ id, threadId })), nextPageToken: null };
        },
        async getMessageMetadata(id) {
          const m = fake.messages.find((x) => x.id === id);
          return { id, threadId: m.threadId, internalDate: m.internalDate, from: m.from, subject: m.subject, date: '' };
        },
        async getMessageBody(id) {
          fake.bodyCalls += 1;
          const b = fake.bodies.get(id);
          if (b instanceof Error) throw b;
          return b ?? { plain: `Body of ${id}. ${BODY_MARKER}`, html: '' };
        },
      }),
    },
  };
});

const { createApp } = await import('../../src/app.js');
const { EmailEvent } = await import('../../src/modules/emails/emailEvent.model.js');
const { setAiProviderForTests } = await import('../../src/ai/provider.factory.js');
const { FallbackProvider } = await import('../../src/ai/providers/fallback.provider.js');
const { FakeProvider, fakeErrors } = await import('../../src/ai/providers/fake.provider.js');
const { GmailError } = await import('../../src/modules/gmail/gmail.errors.js');
const { logger } = await import('../../src/common/logger.js');
const { startTestDb, stopTestDb, clearCollections } = await import('../helpers/testDb.js');

const PASSWORD = 'correct-horse-battery';
let app;
let primary;
let fallback;
let seq = 0;
let userSeq = 0;

const result = (over = {}) => ({
  isJobRelated: true,
  emailType: 'CONFIRMATION',
  company: 'Stripe',
  role: 'Software Engineer Intern',
  coreRole: 'Software Engineer',
  employmentType: 'internship',
  suggestedStatus: 'APPLIED',
  stageDetail: null,
  nextAt: null,
  nextAtHasTime: false,
  nextType: null,
  actionRequired: false,
  actionNote: null,
  rejectionReason: null,
  location: null,
  summary: 'Stripe confirmed the SWE intern application.',
  confidence: 0.9,
  ...over,
});
const notJob = () => result({ isJobRelated: false, emailType: 'OTHER', company: null, role: null, coreRole: null, suggestedStatus: null, summary: 'A newsletter.' });

function deliver(from = 'jobs@acme.com', subject = 'Application received') {
  seq += 1;
  fake.messages.unshift({ id: `m${seq}`, threadId: `t${seq}`, from, subject, internalDate: Date.UTC(2026, 0, 1) + seq * 60_000 });
  return `m${seq}`;
}

/** Register, connect, pick label, sync, approve acme.com. */
async function ready() {
  userSeq += 1;
  const email = `processing-user-${userSeq}@example.com`;
  await request(app).post('/api/auth/register').send({ email, password: PASSWORD }).expect(201);
  const login = await request(app).post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
  const auth = { Authorization: `Bearer ${login.body.accessToken}` };
  const start = await request(app).get('/api/gmail/connect').set(auth);
  const state = new URL(start.body.url).searchParams.get('state');
  const cookie = start.headers['set-cookie'].find((c) => c.startsWith('pt_oauth_nonce=')).split(';')[0];
  await request(app).get(`/api/gmail/callback?code=c&state=${encodeURIComponent(state)}`).set('Cookie', cookie).expect(302);
  await request(app).put('/api/gmail/label').set(auth).send({ labelId: 'Label_1' }).expect(200);
  await request(app).post('/api/gmail/sync').set(auth).expect(200);
  await approveDomain(auth, 'acme.com');
  return auth;
}

/**
 * Approves a domain: PATCH the rule the sync already detected, or add it
 * manually if no email from that domain was synced (adding a duplicate is a 409).
 */
async function approveDomain(auth, domain) {
  const existing = (await request(app).get('/api/gmail/senders?kind=domain').set(auth)).body.items.find(
    (s) => s.value === domain,
  );
  if (existing) {
    await request(app).patch(`/api/gmail/senders/${existing.id}`).set(auth).send({ status: 'approved' }).expect(200);
  } else {
    await request(app).post('/api/gmail/senders').set(auth).send({ kind: 'domain', value: domain }).expect(201);
  }
}

const processRun = (auth, body = {}) => request(app).post('/api/emails/process').set(auth).send(body);
const doc = (gmailMessageId) => EmailEvent.findOne({ gmailMessageId }).lean();

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(async () => {
  app = createApp();
  await clearCollections();
  fake.labels = new Map([['Label_1', { id: 'Label_1', name: 'Placements', type: 'user' }]]);
  fake.messages = [];
  fake.bodies = new Map();
  fake.bodyCalls = 0;
  primary = new FakeProvider({ name: 'gemini', model: 'primary-model' });
  fallback = new FakeProvider({ name: 'gemini', model: 'fallback-model' });
  setAiProviderForTests(new FallbackProvider([primary, fallback]));
});

describe('processing', () => {
  it('queued emails become extracted with a validated result and summary; non-job emails become ignored', async () => {
    const a = deliver();
    const b = deliver('news@acme.com', 'Weekly newsletter');
    const auth = await ready();
    primary.enqueue(result(), notJob());

    const res = await processRun(auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ processed: 2, extracted: 1, ignored: 1, failed: 0, stoppedReason: null, remainingQueued: 0 });

    const ea = await doc(a);
    expect(ea.status).toBe('extracted');
    expect(ea.aiResult).toMatchObject({ company: 'Stripe', suggestedStatus: 'APPLIED', summary: 'Stripe confirmed the SWE intern application.' });
    expect(ea.aiMeta).toMatchObject({ provider: 'gemini', model: 'primary-model', promptVersion: 'extract-v1' });
    expect(ea.confidence).toBe(0.9);
    expect((await doc(b)).status).toBe('ignored');

    const listed = (await request(app).get('/api/emails?status=extracted').set(auth)).body.items[0];
    expect(listed.ai.summary).toBe('Stripe confirmed the SWE intern application.');
    expect(listed.aiMeta.model).toBe('primary-model');
  });

  it('processes oldest first and respects the limit', async () => {
    const first = deliver();
    const second = deliver();
    const auth = await ready();
    const res = await processRun(auth, { limit: 1 });
    expect(res.body).toMatchObject({ processed: 1, remainingQueued: 1 });
    expect((await doc(first)).status).toBe('extracted');
    expect((await doc(second)).status).toBe('queued');
  });

  it('never stores or logs the email body', async () => {
    const spies = ['info', 'warn', 'error', 'debug'].map((lvl) => vi.spyOn(logger, lvl));
    const id = deliver();
    const auth = await ready();
    await processRun(auth).expect(200);

    const raw = JSON.stringify(await EmailEvent.find({}).lean());
    expect(raw).not.toContain(BODY_MARKER);
    expect(raw).not.toMatch(/Body of m/);
    for (const spy of spies) {
      // inspect() copes with circular objects (pino-http logs req/res, which reference each other)
      for (const call of spy.mock.calls) expect(inspect(call, { depth: 8 })).not.toContain(BODY_MARKER);
      spy.mockRestore();
    }
    // ...but the body WAS sent to the AI, inside the delimited block
    expect(primary.lastRequest.user).toContain(`<<<BODY>>>\nBody of ${id}. ${BODY_MARKER}`);
  });

  it('invalid output is retried once, then the email fails; later runs retry it up to 3 attempts', async () => {
    setAiProviderForTests(new FallbackProvider([primary])); // single model
    const id = deliver();
    const auth = await ready();

    primary.enqueue('nonsense', '{"isJobRelated": "maybe"}');
    const run1 = await processRun(auth);
    expect(run1.body).toMatchObject({ processed: 1, failed: 1 });
    expect(primary.calls).toBe(2); // retried once
    let e = await doc(id);
    expect(e).toMatchObject({ status: 'failed', retryCount: 1 });
    expect(e.error).toMatch(/^AI invalid_output/);
    expect(e.aiResult).toBeUndefined();

    primary.enqueue('bad', 'bad');
    await processRun(auth).expect(200);
    primary.enqueue('bad', 'bad');
    await processRun(auth).expect(200);
    e = await doc(id);
    expect(e).toMatchObject({ status: 'failed', retryCount: 3 });

    const calls = primary.calls;
    const run4 = await processRun(auth);
    expect(run4.body.processed).toBe(0); // out of attempts
    expect(primary.calls).toBe(calls);
  });

  it('a failed email is not retried twice in the same run', async () => {
    setAiProviderForTests(new FallbackProvider([primary]));
    deliver();
    const auth = await ready();
    primary.enqueue('bad', 'bad', 'bad', 'bad');
    const res = await processRun(auth);
    expect(res.body.processed).toBe(1);
    expect(primary.calls).toBe(2);
  });

  it('when every model is rate limited the run stops and the rest stay queued', async () => {
    const a = deliver();
    const b = deliver();
    const c = deliver();
    const auth = await ready();
    primary.enqueue(result(), fakeErrors.rateLimited());
    fallback.enqueue(fakeErrors.rateLimited());

    const res = await processRun(auth);
    expect(res.body).toMatchObject({ processed: 1, extracted: 1, stoppedReason: 'ai_rate_limited', remainingQueued: 2 });
    expect((await doc(a)).status).toBe('extracted');
    expect((await doc(b)).status).toBe('queued');
    expect((await doc(b)).retryCount).toBe(0); // a rate limit is not an attempt
    expect((await doc(c)).status).toBe('queued');
  });

  it('a rejected API key stops the run and uses no attempts', async () => {
    const a = deliver();
    const b = deliver();
    const auth = await ready();
    const badKey = new AiError('config', 'AI provider rejected the API key', { status: 401 });
    primary.enqueue(badKey);
    fallback.enqueue(badKey);

    const res = await processRun(auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ processed: 0, failed: 0, stoppedReason: 'ai_config_error', remainingQueued: 2 });
    expect(await doc(a)).toMatchObject({ status: 'queued', retryCount: 0 });
    expect(await doc(b)).toMatchObject({ status: 'queued', retryCount: 0 });

    // Key fixed: the next run processes both.
    const next = await processRun(auth);
    expect(next.body).toMatchObject({ processed: 2, extracted: 2, stoppedReason: null });
  });

  it('the fallback model takes over when the primary fails', async () => {
    const id = deliver();
    const auth = await ready();
    primary.enqueue(fakeErrors.unavailable());
    fallback.enqueue(result({ suggestedStatus: 'INTERVIEW', emailType: 'INTERVIEW' }));
    await processRun(auth).expect(200);
    const e = await doc(id);
    expect(e.status).toBe('extracted');
    expect(e.aiMeta.model).toBe('fallback-model');
    expect(e.aiResult.suggestedStatus).toBe('INTERVIEW');
  });

  it('a message deleted from Gmail fails permanently', async () => {
    const id = deliver();
    const auth = await ready();
    fake.bodies.set(id, new GmailError('not_found'));
    await processRun(auth).expect(200);
    expect(await doc(id)).toMatchObject({ status: 'failed', retryCount: 3, error: 'Message no longer exists in Gmail' });
  });

  it('revoked Gmail access stops the run with 409 and leaves the email queued', async () => {
    const id = deliver();
    const auth = await ready();
    fake.bodies.set(id, new GmailError('invalid_grant'));
    const res = await processRun(auth);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('GMAIL_NEEDS_RECONNECT');
    expect((await doc(id)).status).toBe('queued');
  });

  it('pending and excluded emails are never sent to the AI', async () => {
    deliver('someone@other.com'); // pending sender
    const auth = await ready();
    const res = await processRun(auth);
    expect(res.body.processed).toBe(0);
    expect(fake.bodyCalls).toBe(0);
    expect(primary.calls).toBe(0);
  });

  it('stale "processing" emails (crashed run) are picked up again', async () => {
    const id = deliver();
    const auth = await ready();
    await EmailEvent.collection.updateOne(
      { gmailMessageId: id },
      { $set: { status: 'processing', updatedAt: new Date(Date.now() - 11 * 60 * 1000) } },
    );
    const res = await processRun(auth);
    expect(res.body.extracted).toBe(1);
  });

  it('an AI "not job related" result is not re-queued when the sender is re-approved', async () => {
    const id = deliver('news@acme.com');
    const auth = await ready();
    primary.enqueue(notJob());
    await processRun(auth).expect(200);
    const rule = (await request(app).get('/api/gmail/senders?kind=domain').set(auth)).body.items.find((s) => s.value === 'acme.com');
    await request(app).patch(`/api/gmail/senders/${rule.id}`).set(auth).send({ status: 'excluded' }).expect(200);
    await request(app).patch(`/api/gmail/senders/${rule.id}`).set(auth).send({ status: 'approved' }).expect(200);
    expect((await doc(id)).status).toBe('ignored');
  });
});

describe('reprocess', () => {
  it('re-extracts an extracted email with a fresh result', async () => {
    const id = deliver();
    const auth = await ready();
    await processRun(auth).expect(200);
    const emailId = String((await doc(id))._id);

    primary.enqueue(result({ suggestedStatus: 'REJECTED', emailType: 'REJECTION', summary: 'Rejected.' }));
    const res = await request(app).post(`/api/emails/${emailId}/reprocess`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({ processed: 1, extracted: 1 });
    expect(res.body.email).toMatchObject({ status: 'extracted', retryCount: 0 });
    expect(res.body.email.ai.suggestedStatus).toBe('REJECTED');
  });

  it('a permanently failed email can be reprocessed', async () => {
    setAiProviderForTests(new FallbackProvider([primary]));
    const id = deliver();
    const auth = await ready();
    await EmailEvent.updateOne({ gmailMessageId: id }, { $set: { status: 'failed', retryCount: 3, error: 'x' } });
    const emailId = String((await doc(id))._id);
    const res = await request(app).post(`/api/emails/${emailId}/reprocess`).set(auth);
    expect(res.body.email).toMatchObject({ status: 'extracted', error: null });
  });

  it('refuses emails that are not ready, and other users\' emails', async () => {
    const pending = deliver('someone@other.com');
    const auth = await ready();
    const pendingId = String((await doc(pending))._id);
    const res = await request(app).post(`/api/emails/${pendingId}/reprocess`).set(auth);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Approve this sender first');

    app = createApp();
    const other = await ready();
    expect((await request(app).post(`/api/emails/${pendingId}/reprocess`).set(other)).status).toBe(404);
  });
});