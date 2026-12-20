// Senders/emails/sync HTTP checks that need no database.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import request from 'supertest';
import { authService } from '../../src/modules/auth/auth.service.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const auth = { Authorization: 'Bearer t' };

beforeAll(() => {
  vi.spyOn(authService, 'authenticateAccessToken').mockResolvedValue({ userId: '6650f0c2a1b2c3d4e5f60718' });
});

describe('auth required', () => {
  it.each([
    ['post', '/api/gmail/sync'],
    ['get', '/api/gmail/senders'],
    ['post', '/api/gmail/senders'],
    ['get', '/api/emails'],
  ])('%s %s -> 401 without a token', async (method, path) => {
    vi.mocked(authService.authenticateAccessToken).mockClear();
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
  });
});

describe('sender validation', () => {
  it.each([
    [{ kind: 'domain', value: 'not a domain' }, 'body.value'],
    [{ kind: 'domain', value: 'localhost' }, 'body.value'],
    [{ kind: 'address', value: 'stripe.com' }, 'body.value'],
    [{ kind: 'ip', value: '1.2.3.4' }, 'body.kind'],
    [{ kind: 'domain', value: 'stripe.com', status: 'pending' }, 'body.status'],
    [{ kind: 'domain', value: 'stripe.com', extra: 1 }, 'body'],
  ])('rejects %j', async (body, path) => {
    const res = await request(app).post('/api/gmail/senders').set(auth).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toContain(path);
  });

  it('PATCH rejects an unknown status and a bad id', async () => {
    const bad = await request(app).patch('/api/gmail/senders/6650f0c2a1b2c3d4e5f60718').set(auth).send({ status: 'maybe' });
    expect(bad.status).toBe(400);
    const badId = await request(app).patch('/api/gmail/senders/nope').set(auth).send({ status: 'approved' });
    expect(badId.status).toBe(400);
  });

  it('list queries reject unknown filters', async () => {
    for (const qs of ['status=queued', 'kind=ip', 'limit=500', 'q=x']) {
      expect((await request(app).get(`/api/gmail/senders?${qs}`).set(auth)).status, qs).toBe(400);
    }
    for (const qs of ['status=done', 'page=0', 'sort=x']) {
      expect((await request(app).get(`/api/emails?${qs}`).set(auth)).status, qs).toBe(400);
    }
  });

  it('sync takes no body', async () => {
    const res = await request(app).post('/api/gmail/sync').set(auth).send({ q: 'from:stripe' });
    expect(res.status).toBe(400);
  });
});