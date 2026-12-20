// Gmail connection flow against a real MongoDB, with Google mocked out.
// gmail.client.js is the only file that talks to Google, so replacing it here
// exercises everything else for real: state + nonce, encryption, storage.
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';

const google = vi.hoisted(() => ({
  exchangeCode: vi.fn(),
  getProfileEmail: vi.fn(),
  listLabels: vi.fn(),
  getLabel: vi.fn(),
  revokeToken: vi.fn(),
}));

vi.mock('../../src/modules/gmail/gmail.client.js', async () => {
  const { GmailError } = await import('../../src/modules/gmail/gmail.errors.js');
  const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
  return {
    GMAIL_READONLY_SCOPE: SCOPE,
    gmailClient: {
      buildAuthUrl: (state) => `https://accounts.google.com/o/oauth2/v2/auth?state=${encodeURIComponent(state)}`,
      ...google,
    },
    __GmailError: GmailError,
  };
});

const { createApp } = await import('../../src/app.js');
const { ConnectedAccount } = await import('../../src/modules/gmail/connectedAccount.model.js');
const { decryptWithKey } = await import('../../src/modules/gmail/tokenCrypto.js');
const { GmailError } = await import('../../src/modules/gmail/gmail.errors.js');
const { startTestDb, stopTestDb, clearCollections } = await import('../helpers/testDb.js');

const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const PASSWORD = 'correct-horse-battery';
let app;

async function loginAs(email) {
  await request(app).post('/api/auth/register').send({ email, password: PASSWORD }).expect(201);
  const res = await request(app).post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
  return { Authorization: `Bearer ${res.body.accessToken}` };
}

/** Runs connect -> Google -> callback in one "browser" and returns the redirect URL. */
async function connectGmail(auth, { refreshToken = '1//fake-refresh-token-A', email = 'student@gmail.com', scopes = [SCOPE] } = {}) {
  google.exchangeCode.mockResolvedValueOnce({ refreshToken, scopes });
  google.getProfileEmail.mockResolvedValueOnce(email);
  const start = await request(app).get('/api/gmail/connect').set(auth).expect(200);
  const state = new URL(start.body.url).searchParams.get('state');
  const nonceCookie = start.headers['set-cookie'].find((c) => c.startsWith('pt_oauth_nonce=')).split(';')[0];
  const cb = await request(app)
    .get(`/api/gmail/callback?code=auth-code&state=${encodeURIComponent(state)}&scope=${encodeURIComponent(SCOPE)}`)
    .set('Cookie', nonceCookie);
  expect(cb.status).toBe(302);
  return new URL(cb.headers.location);
}

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(async () => {
  app = createApp();
  await clearCollections();
  Object.values(google).forEach((fn) => fn.mockReset());
});

describe('connect', () => {
  it('stores the refresh token encrypted (never the raw 1// value) and redirects as connected', async () => {
    const auth = await loginAs('connect@example.com');
    const loc = await connectGmail(auth);
    expect(loc.searchParams.get('gmail')).toBe('connected');

    const raw = await ConnectedAccount.findOne({}).select('+encryptedRefreshToken').lean();
    expect(raw.encryptedRefreshToken.startsWith('v1.')).toBe(true);
    expect(raw.encryptedRefreshToken).not.toContain('1//');
    expect(decryptWithKey(raw.encryptedRefreshToken, process.env.TOKEN_ENCRYPTION_KEY)).toBe('1//fake-refresh-token-A');
    expect(raw.status).toBe('active');

    const status = await request(app).get('/api/gmail/status').set(auth);
    expect(status.body).toMatchObject({ connected: true, googleEmail: 'student@gmail.com', status: 'active', labelId: null });
    expect(JSON.stringify(status.body)).not.toMatch(/encrypted|1\/\//);
  });

  it('rejects a grant without the gmail.readonly scope, or without a refresh token', async () => {
    const auth = await loginAs('scope@example.com');
    expect((await connectGmail(auth, { scopes: ['openid'] })).searchParams.get('reason')).toBe('missing_scope');
    expect((await connectGmail(auth, { refreshToken: null })).searchParams.get('reason')).toBe('no_refresh_token');
    expect(await ConnectedAccount.countDocuments()).toBe(0);
  });

  it('a failed code exchange redirects with exchange_failed', async () => {
    const auth = await loginAs('exchange@example.com');
    google.exchangeCode.mockRejectedValueOnce(new GmailError('invalid_grant'));
    const start = await request(app).get('/api/gmail/connect').set(auth);
    const state = new URL(start.body.url).searchParams.get('state');
    const cookie = start.headers['set-cookie'].find((c) => c.startsWith('pt_oauth_nonce=')).split(';')[0];
    const cb = await request(app).get(`/api/gmail/callback?code=x&state=${encodeURIComponent(state)}`).set('Cookie', cookie);
    expect(new URL(cb.headers.location).searchParams.get('reason')).toBe('exchange_failed');
  });

  it('status is not connected for a user without an account', async () => {
    const auth = await loginAs('none@example.com');
    const res = await request(app).get('/api/gmail/status').set(auth);
    expect(res.body).toEqual({ connected: false, googleEmail: null, status: null, labelId: null, labelName: null, lastSyncedAt: null });
  });
});

describe('labels', () => {
  it('lists only user labels, sorted by name, using the decrypted token', async () => {
    const auth = await loginAs('labels@example.com');
    await connectGmail(auth);
    google.listLabels.mockResolvedValueOnce([
      { id: 'INBOX', name: 'INBOX', type: 'system' },
      { id: 'Label_2', name: 'Recruiters', type: 'user' },
      { id: 'Label_1', name: 'Placements', type: 'user' },
    ]);
    const res = await request(app).get('/api/gmail/labels').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.labels).toEqual([
      { id: 'Label_1', name: 'Placements' },
      { id: 'Label_2', name: 'Recruiters' },
    ]);
    expect(google.listLabels).toHaveBeenCalledWith('1//fake-refresh-token-A');
  });

  it('saves the chosen label ID; rejects unknown and system labels', async () => {
    const auth = await loginAs('select@example.com');
    await connectGmail(auth);

    google.getLabel.mockResolvedValueOnce({ id: 'Label_1', name: 'Placements', type: 'user' });
    const ok = await request(app).put('/api/gmail/label').set(auth).send({ labelId: 'Label_1' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ labelId: 'Label_1', labelName: 'Placements' });
    expect((await ConnectedAccount.findOne({}).lean()).labelId).toBe('Label_1');

    google.getLabel.mockRejectedValueOnce(new GmailError('not_found'));
    const missing = await request(app).put('/api/gmail/label').set(auth).send({ labelId: 'Label_999' });
    expect(missing.status).toBe(404);
    expect(missing.body.error).toMatchObject({ code: 'LABEL_NOT_FOUND', message: 'Label not found, please reselect' });

    google.getLabel.mockResolvedValueOnce({ id: 'INBOX', name: 'INBOX', type: 'system' });
    const system = await request(app).put('/api/gmail/label').set(auth).send({ labelId: 'INBOX' });
    expect(system.status).toBe(400);
    expect((await ConnectedAccount.findOne({}).lean()).labelId).toBe('Label_1'); // unchanged
  });

  it('labels before connecting -> 409 GMAIL_NOT_CONNECTED', async () => {
    const auth = await loginAs('early@example.com');
    const res = await request(app).get('/api/gmail/labels').set(auth);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('GMAIL_NOT_CONNECTED');
  });
});

describe('invalid_grant and reconnect', () => {
  it('invalid_grant sets needs_reconnect; later calls fail fast; reconnecting restores active', async () => {
    const auth = await loginAs('revoked@example.com');
    await connectGmail(auth);
    google.getLabel.mockResolvedValueOnce({ id: 'Label_1', name: 'Placements', type: 'user' });
    await request(app).put('/api/gmail/label').set(auth).send({ labelId: 'Label_1' }).expect(200);

    google.listLabels.mockRejectedValueOnce(new GmailError('invalid_grant'));
    const res = await request(app).get('/api/gmail/labels').set(auth);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('GMAIL_NEEDS_RECONNECT');
    expect((await request(app).get('/api/gmail/status').set(auth)).body.status).toBe('needs_reconnect');

    google.listLabels.mockClear();
    await request(app).get('/api/gmail/labels').set(auth).expect(409);
    expect(google.listLabels).not.toHaveBeenCalled();

    // Same Google account reconnects: active again, label kept, old grant NOT revoked.
    await connectGmail(auth, { refreshToken: '1//fake-refresh-token-B' });
    const status = (await request(app).get('/api/gmail/status').set(auth)).body;
    expect(status).toMatchObject({ status: 'active', labelId: 'Label_1' });
    expect(google.revokeToken).not.toHaveBeenCalled();
  });

  it('switching to a different Google account resets the label and revokes the old grant', async () => {
    const auth = await loginAs('switch@example.com');
    await connectGmail(auth, { refreshToken: '1//old', email: 'old@gmail.com' });
    google.getLabel.mockResolvedValueOnce({ id: 'Label_1', name: 'Placements', type: 'user' });
    await request(app).put('/api/gmail/label').set(auth).send({ labelId: 'Label_1' }).expect(200);

    await connectGmail(auth, { refreshToken: '1//new', email: 'new@gmail.com' });
    const status = (await request(app).get('/api/gmail/status').set(auth)).body;
    expect(status).toMatchObject({ googleEmail: 'new@gmail.com', labelId: null, labelName: null });
    expect(google.revokeToken).toHaveBeenCalledWith('1//old');
    expect(await ConnectedAccount.countDocuments()).toBe(1);
  });
});

describe('disconnect', () => {
  it('revokes the token at Google and deletes the connection', async () => {
    const auth = await loginAs('bye@example.com');
    await connectGmail(auth);
    google.revokeToken.mockResolvedValueOnce();
    const res = await request(app).delete('/api/gmail/connection').set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ revoked: true, emailDataDeleted: false });
    expect(google.revokeToken).toHaveBeenCalledWith('1//fake-refresh-token-A');
    expect(await ConnectedAccount.countDocuments()).toBe(0);
  });

  it('still deletes the connection when Google revoke fails', async () => {
    const auth = await loginAs('byefail@example.com');
    await connectGmail(auth);
    google.revokeToken.mockRejectedValueOnce(new GmailError('unavailable'));
    const res = await request(app).delete('/api/gmail/connection').set(auth);
    expect(res.body.revoked).toBe(false);
    expect(await ConnectedAccount.countDocuments()).toBe(0);
  });

  it('keeps applications', async () => {
    const auth = await loginAs('keep@example.com');
    await request(app).post('/api/applications').set(auth).send({ companyName: 'Acme', appliedDate: '2026-01-01', status: 'APPLIED' }).expect(201);
    await connectGmail(auth);
    google.revokeToken.mockResolvedValueOnce();
    await request(app).delete('/api/gmail/connection?deleteEmailData=true').set(auth).expect(200);
    expect((await request(app).get('/api/applications').set(auth)).body.total).toBe(1);
  });
});

describe('isolation', () => {
  it("one user's connection is invisible to another", async () => {
    const alice = await loginAs('alice@example.com');
    const bob = await loginAs('bob@example.com');
    await connectGmail(alice);
    expect((await request(app).get('/api/gmail/status').set(bob)).body.connected).toBe(false);
    expect((await request(app).delete('/api/gmail/connection').set(bob)).status).toBe(409);
    expect(await ConnectedAccount.countDocuments()).toBe(1);
  });
});