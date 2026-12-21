// Apply/resolve request validation that needs no database.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import request from 'supertest';
import { authService } from '../../src/modules/auth/auth.service.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const auth = { Authorization: 'Bearer t' };
const id = '6650f0c2a1b2c3d4e5f60718';

beforeAll(() => {
  vi.spyOn(authService, 'authenticateAccessToken').mockResolvedValue({ userId: id });
});

describe('apply / resolve validation', () => {
  it('both require authentication', async () => {
    vi.mocked(authService.authenticateAccessToken).mockClear();
    expect((await request(app).post('/api/emails/apply')).status).toBe(401);
    expect((await request(app).patch(`/api/emails/${id}/resolve`)).status).toBe(401);
  });

  it.each([
    [{}, 'missing action'],
    [{ action: 'merge' }, 'unknown action'],
    [{ action: 'link' }, 'link without applicationId'],
    [{ action: 'link', applicationId: 'nope' }, 'link with a bad id'],
    [{ action: 'create', status: 'OFFER' }, 'create with a non-existent status'],
    [{ action: 'dismiss', applicationId: id }, 'dismiss with extra fields'],
    [{ action: 'create', companyName: '' }, 'create with an empty company'],
  ])('resolve rejects %j (%s)', async (body) => {
    const res = await request(app).patch(`/api/emails/${id}/resolve`).set(auth).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('apply rejects a bad limit and unknown keys', async () => {
    expect((await request(app).post('/api/emails/apply').set(auth).send({ limit: 0 })).status).toBe(400);
    expect((await request(app).post('/api/emails/apply').set(auth).send({ limit: 1000 })).status).toBe(400);
    expect((await request(app).post('/api/emails/apply').set(auth).send({ force: true })).status).toBe(400);
  });
});