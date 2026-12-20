// Phase 4 against a real MongoDB, with Gmail mocked (gmail.client.js is the
// only file that talks to Google). A fake mailbox holds messages newest first.
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';

const fake = vi.hoisted(() => ({
  labels: new Map(), // id -> { id, name, type }
  messages: [], // newest first: { id, threadId, from, subject, internalDate }
  pageSize: 3,
  failMetadataFor: new Set(),
  calls: { list: 0, metadata: 0 },
  listDelayMs: 0,
}));

vi.mock('../../src/modules/gmail/gmail.client.js', async () => {
  const { GmailError } = await import('../../src/modules/gmail/gmail.errors.js');
  const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
  const getLabel = async (id) => {
    const l = fake.labels.get(id);
    if (!l) throw new GmailError('not_found');
    return l;
  };
  return {
    GMAIL_READONLY_SCOPE: SCOPE,
    gmailClient: {
      buildAuthUrl: (state) => `https://accounts.google.com/o/oauth2/v2/auth?state=${encodeURIComponent(state)}`,
      exchangeCode: async () => ({ refreshToken: '1//rt', scopes: [SCOPE] }),
      getProfileEmail: async () => 'student@gmail.com',
      listLabels: async () => [...fake.labels.values()],
      getLabel: async (_rt, id) => getLabel(id),
      revokeToken: async () => {},
      openMailbox: () => ({
        getLabel,
        async listMessageIds(labelId, pageToken) {
          fake.calls.list += 1;
          if (fake.listDelayMs) await new Promise((r) => setTimeout(r, fake.listDelayMs));
          if (!fake.labels.has(labelId)) throw new GmailError('not_found');
          const start = pageToken ? Number(pageToken) : 0;
          const slice = fake.messages.slice(start, start + fake.pageSize);
          const next = start + fake.pageSize < fake.messages.length ? String(start + fake.pageSize) : null;
          return { messages: slice.map(({ id, threadId }) => ({ id, threadId })), nextPageToken: next };
        },
        async getMessageMetadata(id) {
          fake.calls.metadata += 1;
          if (fake.failMetadataFor.has(id)) throw new GmailError('unavailable');
          const m = fake.messages.find((x) => x.id === id);
          return { id: m.id, threadId: m.threadId, internalDate: m.internalDate, from: m.from, subject: m.subject, date: '' };
        },
      }),
    },
  };
});

const { createApp } = await import('../../src/app.js');
const { EmailEvent } = await import('../../src/modules/emails/emailEvent.model.js');
const { SenderRule } = await import('../../src/modules/senders/sender.model.js');
const { startTestDb, stopTestDb, clearCollections } = await import('../helpers/testDb.js');

const PASSWORD = 'correct-horse-battery';
let app;
let seq = 0;

/** Adds a message at the TOP of the mailbox (newest). */
function deliver(from, subject = 'Your application') {
  seq += 1;
  fake.messages.unshift({ id: `m${seq}`, threadId: `t${seq}`, from, subject, internalDate: Date.UTC(2026, 0, 1) + seq * 60_000 });
  return `m${seq}`;
}

async function setupUser(email = 'sync@example.com') {
  await request(app).post('/api/auth/register').send({ email, password: PASSWORD }).expect(201);
  const login = await request(app).post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
  const auth = { Authorization: `Bearer ${login.body.accessToken}` };
  const start = await request(app).get('/api/gmail/connect').set(auth);
  const state = new URL(start.body.url).searchParams.get('state');
  const cookie = start.headers['set-cookie'].find((c) => c.startsWith('pt_oauth_nonce=')).split(';')[0];
  await request(app).get(`/api/gmail/callback?code=c&state=${encodeURIComponent(state)}`).set('Cookie', cookie).expect(302);
  await request(app).put('/api/gmail/label').set(auth).send({ labelId: 'Label_1' }).expect(200);
  return auth;
}

const sync = (auth) => request(app).post('/api/gmail/sync').set(auth);
const senders = async (auth, qs = '') => (await request(app).get(`/api/gmail/senders${qs}`).set(auth)).body.items;
const statusOf = async (gmailMessageId) => (await EmailEvent.findOne({ gmailMessageId }).lean()).status;

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(async () => {
  app = createApp();
  await clearCollections();
  fake.labels = new Map([['Label_1', { id: 'Label_1', name: 'Placements', type: 'user' }]]);
  fake.messages = [];
  fake.pageSize = 3;
  fake.failMetadataFor = new Set();
  fake.calls = { list: 0, metadata: 0 };
  fake.listDelayMs = 0;
});

describe('first sync and deduplication', () => {
  it('reads every page, stores metadata only, detects senders as pending', async () => {
    const auth = await setupUser();
    deliver('Stripe <jobs@mail.stripe.com>');
    deliver('Stripe <jobs@mail.stripe.com>');
    deliver('Stripe HR <hr@mail.stripe.com>');
    deliver('Workday <no-reply@myworkday.com>');
    deliver('Jane Recruiter <jane.recruits@gmail.com>');
    deliver('Garbage header');

    const res = await sync(auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      firstRun: true,
      pagesScanned: 2,
      newMessages: 6,
      inserted: 6,
      alreadyKnown: 0,
      byStatus: { pending_sender: 5, queued: 0, ignored: 1 },
    });

    const stored = await EmailEvent.find({}).lean();
    expect(stored).toHaveLength(6);
    for (const e of stored) {
      expect(Object.keys(e)).not.toContain('body');
      expect(e.receivedAt).toBeInstanceOf(Date);
    }

    const list = await senders(auth, '?status=pending');
    const byValue = Object.fromEntries(list.map((s) => [`${s.kind}|${s.value}`, s.messageCount]));
    expect(byValue).toEqual({
      'address|jobs@mail.stripe.com': 2,
      'address|hr@mail.stripe.com': 1,
      'domain|mail.stripe.com': 3,
      'address|no-reply@myworkday.com': 1,
      'domain|myworkday.com': 1,
      'address|jane.recruits@gmail.com': 1, // no gmail.com domain rule
    });
    expect(list[0]).toMatchObject({ value: 'mail.stripe.com', messageCount: 3, source: 'detected' }); // most emails first

    const status = (await request(app).get('/api/gmail/status').set(auth)).body;
    expect(status.lastSyncedAt).not.toBeNull();
  });

  it('a second sync adds nothing and stops at the first page', async () => {
    const auth = await setupUser();
    for (let i = 0; i < 7; i++) deliver(`r${i}@acme.com`);
    await sync(auth).expect(200);

    fake.calls.list = 0;
    const second = await sync(auth);
    expect(second.body).toMatchObject({ firstRun: false, inserted: 0, newMessages: 0, pagesScanned: 1 });
    expect(fake.calls.list).toBe(1);
    expect(await EmailEvent.countDocuments()).toBe(7);
    expect((await SenderRule.findOne({ kind: 'domain', value: 'acme.com' }).lean()).messageCount).toBe(7);
  });

  it('an incremental sync stores only the new messages', async () => {
    const auth = await setupUser();
    deliver('a@acme.com');
    deliver('b@acme.com');
    await sync(auth).expect(200);
    deliver('c@acme.com');
    const res = await sync(auth);
    expect(res.body).toMatchObject({ firstRun: false, newMessages: 1, inserted: 1, alreadyKnown: 2 });
    expect(await EmailEvent.countDocuments()).toBe(3);
  });

  it('a failure part-way leaves no gap: the next run fills in the rest', async () => {
    const auth = await setupUser();
    fake.pageSize = 10;
    const ids = [];
    for (let i = 0; i < 8; i++) ids.push(deliver(`r${i}@acme.com`)); // ids[0] oldest ... ids[7] newest
    fake.failMetadataFor.add(ids[6]); // fails in the second batch (oldest-first order)

    const first = await sync(auth);
    expect(first.status).toBe(503);
    const stored = (await EmailEvent.find({}).lean()).map((e) => e.gmailMessageId).sort();
    expect(stored).toEqual(ids.slice(0, 6).sort()); // contiguous oldest block
    expect((await request(app).get('/api/gmail/status').set(auth)).body.lastSyncedAt).toBeNull();

    fake.failMetadataFor.clear();
    const second = await sync(auth);
    expect(second.status).toBe(200);
    expect(second.body.inserted).toBe(2);
    expect(await EmailEvent.countDocuments()).toBe(8);
  });
});

describe('approve and exclude', () => {
  it('approving moves waiting emails to queued; excluding moves them to ignored', async () => {
    const auth = await setupUser();
    const a = deliver('jobs@mail.stripe.com');
    const b = deliver('hr@mail.stripe.com');
    const c = deliver('no-reply@myworkday.com');
    await sync(auth).expect(200);

    const domainRule = (await senders(auth)).find((s) => s.value === 'mail.stripe.com');
    const approve = await request(app).patch(`/api/gmail/senders/${domainRule.id}`).set(auth).send({ status: 'approved' });
    expect(approve.status).toBe(200);
    expect(approve.body.emailsMoved).toEqual({ queued: 2, ignored: 0, pending_sender: 0 });
    expect(await statusOf(a)).toBe('queued');
    expect(await statusOf(b)).toBe('queued');
    expect(await statusOf(c)).toBe('pending_sender');

    // Address rule beats the approved domain rule.
    const hrRule = (await senders(auth)).find((s) => s.value === 'hr@mail.stripe.com');
    const exclude = await request(app).patch(`/api/gmail/senders/${hrRule.id}`).set(auth).send({ status: 'excluded' });
    expect(exclude.body.emailsMoved.ignored).toBe(1);
    expect(await statusOf(b)).toBe('ignored');
    expect(await statusOf(a)).toBe('queued');

    // Resetting the address rule to pending hands the decision back to the domain rule.
    await request(app).patch(`/api/gmail/senders/${hrRule.id}`).set(auth).send({ status: 'pending' }).expect(200);
    expect(await statusOf(b)).toBe('queued');
  });

  it('new emails from an already-approved sender arrive queued', async () => {
    const auth = await setupUser();
    deliver('jobs@acme.com');
    await sync(auth).expect(200);
    const rule = (await senders(auth)).find((s) => s.kind === 'domain');
    await request(app).patch(`/api/gmail/senders/${rule.id}`).set(auth).send({ status: 'approved' }).expect(200);
    const later = deliver('offers@careers.acme.com'); // a subdomain, covered by the acme.com rule
    const res = await sync(auth);
    expect(res.body.byStatus.queued).toBe(1);
    expect(await statusOf(later)).toBe('queued');
  });

  it('emails already processed by the AI are never moved by sender changes', async () => {
    const auth = await setupUser();
    const id = deliver('jobs@acme.com');
    await sync(auth).expect(200);
    await EmailEvent.updateOne({ gmailMessageId: id }, { $set: { status: 'extracted' } });
    const rule = (await senders(auth)).find((s) => s.kind === 'domain');
    await request(app).patch(`/api/gmail/senders/${rule.id}`).set(auth).send({ status: 'excluded' }).expect(200);
    expect(await statusOf(id)).toBe('extracted');
  });

  it('manual add covers subdomains and re-evaluates existing emails; duplicates -> 409', async () => {
    const auth = await setupUser();
    const id = deliver('jobs@mail.stripe.com');
    await sync(auth).expect(200);
    const res = await request(app).post('/api/gmail/senders').set(auth).send({ kind: 'domain', value: '@Stripe.com' });
    expect(res.status).toBe(201);
    expect(res.body.sender).toMatchObject({ kind: 'domain', value: 'stripe.com', status: 'approved', source: 'manual' });
    expect(res.body.emailsMoved.queued).toBe(1);
    expect(await statusOf(id)).toBe('queued');

    const dup = await request(app).post('/api/gmail/senders').set(auth).send({ kind: 'domain', value: 'stripe.com' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('SENDER_EXISTS');
  });
});

describe('errors and guards', () => {
  it('a deleted label returns "Label not found, please reselect"', async () => {
    const auth = await setupUser();
    fake.labels.delete('Label_1');
    const res = await sync(auth);
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'LABEL_NOT_FOUND', message: 'Label not found, please reselect' });
  });

  it('no label selected -> 409 LABEL_NOT_SELECTED', async () => {
    await request(app).post('/api/auth/register').send({ email: 'nolabel@example.com', password: PASSWORD });
    const login = await request(app).post('/api/auth/login').send({ email: 'nolabel@example.com', password: PASSWORD });
    const auth = { Authorization: `Bearer ${login.body.accessToken}` };
    const start = await request(app).get('/api/gmail/connect').set(auth);
    const state = new URL(start.body.url).searchParams.get('state');
    const cookie = start.headers['set-cookie'].find((c) => c.startsWith('pt_oauth_nonce=')).split(';')[0];
    await request(app).get(`/api/gmail/callback?code=c&state=${encodeURIComponent(state)}`).set('Cookie', cookie);
    const res = await sync(auth);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('LABEL_NOT_SELECTED');
  });

  it('only one sync runs at a time per user', async () => {
    const auth = await setupUser();
    deliver('a@acme.com');
    fake.listDelayMs = 300;
    const [one, two] = await Promise.all([sync(auth), sync(auth)]);
    const statuses = [one.status, two.status].sort();
    expect(statuses).toEqual([200, 409]);
    const blocked = one.status === 409 ? one : two;
    expect(blocked.body.error.code).toBe('SYNC_IN_PROGRESS');
    expect(await EmailEvent.countDocuments()).toBe(1);
  });

  it('sync is rate limited per user (10 per minute)', async () => {
    const auth = await setupUser();
    for (let i = 0; i < 10; i++) await sync(auth).expect(200);
    const res = await sync(auth);
    expect(res.status).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });
});

describe('isolation and data rules', () => {
  it("users never see or change each other's emails and senders", async () => {
    const alice = await setupUser('alice@example.com');
    deliver('jobs@acme.com');
    await sync(alice).expect(200);
    const bob = await setupUser('bob@example.com');

    expect((await request(app).get('/api/emails').set(bob)).body.total).toBe(0);
    const aliceRule = (await senders(alice))[0];
    expect((await request(app).patch(`/api/gmail/senders/${aliceRule.id}`).set(bob).send({ status: 'approved' })).status).toBe(404);
    expect((await senders(alice))[0].status).toBe('pending');
  });

  it('GET /api/emails paginates newest first and filters by status', async () => {
    const auth = await setupUser();
    deliver('a@acme.com', 'first');
    deliver('b@acme.com', 'second');
    deliver('nobody', 'third');
    await sync(auth).expect(200);
    const page = (await request(app).get('/api/emails?limit=2').set(auth)).body;
    expect(page).toMatchObject({ total: 3, totalPages: 2, page: 1 });
    expect(page.items.map((e) => e.subject)).toEqual(['third', 'second']);
    const ignored = (await request(app).get('/api/emails?status=ignored').set(auth)).body;
    expect(ignored.items.map((e) => e.subject)).toEqual(['third']);
  });

  it('deleting an application unlinks its emails', async () => {
    const auth = await setupUser();
    const id = deliver('a@acme.com');
    await sync(auth).expect(200);
    const app1 = await request(app).post('/api/applications').set(auth).send({ companyName: 'Acme', appliedDate: '2026-01-01', status: 'APPLIED' });
    await EmailEvent.updateOne({ gmailMessageId: id }, { $set: { applicationId: app1.body.application.id } });
    await request(app).delete(`/api/applications/${app1.body.application.id}`).set(auth).expect(204);
    expect((await EmailEvent.findOne({ gmailMessageId: id }).lean()).applicationId).toBeNull();
  });

  it('disconnect with deleteEmailData=true deletes emails and senders but keeps applications', async () => {
    const auth = await setupUser();
    deliver('a@acme.com');
    await sync(auth).expect(200);
    await request(app).post('/api/applications').set(auth).send({ companyName: 'Acme', appliedDate: '2026-01-01', status: 'APPLIED' }).expect(201);
    const res = await request(app).delete('/api/gmail/connection?deleteEmailData=true').set(auth);
    expect(res.body).toEqual({ revoked: true, emailDataDeleted: true });
    expect(await EmailEvent.countDocuments()).toBe(0);
    expect(await SenderRule.countDocuments()).toBe(0);
    expect((await request(app).get('/api/applications').set(auth)).body.total).toBe(1);
  });

  it('disconnect without the flag keeps email data', async () => {
    const auth = await setupUser();
    deliver('a@acme.com');
    await sync(auth).expect(200);
    await request(app).delete('/api/gmail/connection').set(auth).expect(200);
    expect(await EmailEvent.countDocuments()).toBe(1);
  });
});