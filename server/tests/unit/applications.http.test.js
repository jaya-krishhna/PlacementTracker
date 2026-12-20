// HTTP checks for applications/dashboard that need no database:
// auth is required, and invalid input is rejected before any DB call.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import request from 'supertest';
import { authService } from '../../src/modules/auth/auth.service.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const auth = { Authorization: 'Bearer test-token' };
const valid = { companyName: 'Stripe', appliedDate: '2026-03-14', status: 'APPLIED' };

beforeAll(() => {
  // Bypass the DB-backed token check; validation runs after auth.
  vi.spyOn(authService, 'authenticateAccessToken').mockResolvedValue({
    userId: '6650f0c2a1b2c3d4e5f60718',
  });
});

describe('applications: auth', () => {
  it('requires a Bearer token on every route', async () => {
    vi.mocked(authService.authenticateAccessToken).mockClear();
    const res = await request(app).get('/api/applications');
    expect(res.status).toBe(401);
    const dash = await request(app).get('/api/dashboard/summary');
    expect(dash.status).toBe(401);
  });
});

describe('applications: validation', () => {
  it('rejects a missing companyName, bad status and bad date', async () => {
    const res = await request(app)
      .post('/api/applications')
      .set(auth)
      .send({ appliedDate: '14/03/2026', status: 'OFFER' });
    expect(res.status).toBe(400);
    const paths = res.body.error.details.map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['body.companyName', 'body.status', 'body.appliedDate']));
  });

  it('rejects a date-time without an offset (ambiguous)', async () => {
    const res = await request(app)
      .post('/api/applications')
      .set(auth)
      .send({ ...valid, nextAt: '2026-03-20T15:00:00' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('body.nextAt');
  });

  it('rejects server-managed and unknown fields', async () => {
    for (const extra of [{ source: 'email' }, { companyKey: 'x' }, { lastEmailSummary: 'x' }, { userId: 'x' }]) {
      const res = await request(app).post('/api/applications').set(auth).send({ ...valid, ...extra });
      expect(res.status).toBe(400);
    }
  });

  it('rejects a non-http job link and a negative package', async () => {
    const res = await request(app)
      .post('/api/applications')
      .set(auth)
      .send({ ...valid, jobLink: 'javascript:alert(1)', packageLpa: -1 });
    expect(res.status).toBe(400);
    const paths = res.body.error.details.map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['body.jobLink', 'body.packageLpa']));
  });

  it('rejects an invalid id and an empty PATCH', async () => {
    const bad = await request(app).get('/api/applications/not-an-id').set(auth);
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe('params.id');
    const empty = await request(app).patch('/api/applications/6650f0c2a1b2c3d4e5f60718').set(auth).send({});
    expect(empty.status).toBe(400);
  });

  it('validates list query: page/limit bounds, sort values, unknown params', async () => {
    for (const qs of ['limit=101', 'page=0', 'sort=password', 'status=OFFER', 'foo=bar']) {
      const res = await request(app).get(`/api/applications?${qs}`).set(auth);
      expect(res.status, qs).toBe(400);
    }
  });
});