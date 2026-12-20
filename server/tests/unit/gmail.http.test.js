// Gmail routes that need no database: auth, consent URL, nonce cookie,
// and callback failures always redirecting to the frontend.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import request from 'supertest';
import { authService } from '../../src/modules/auth/auth.service.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const userId = '6650f0c2a1b2c3d4e5f60718';

beforeAll(() => {
  vi.spyOn(authService, 'authenticateAccessToken').mockResolvedValue({ userId });
});

describe('GET /api/gmail/connect', () => {
  it('requires authentication', async () => {
    const res = await request(app).get('/api/gmail/connect');
    expect(res.status).toBe(401);
  });

  it('returns a read-only, offline consent URL and sets the nonce cookie', async () => {
    const res = await request(app).get('/api/gmail/connect').set('Authorization', 'Bearer t');
    expect(res.status).toBe(200);
    const url = new URL(res.body.url);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/gmail.readonly');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:8080/api/gmail/callback');
    expect(url.searchParams.get('client_id')).toBe('test-client-id.apps.googleusercontent.com');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('state')).toBeTruthy();

    const cookie = res.headers['set-cookie'].join(';');
    expect(cookie).toMatch(/pt_oauth_nonce=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\/api\/gmail\/callback/);
  });
});

describe('GET /api/gmail/callback failures', () => {
  const expectRedirect = (res, reason) => {
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.location);
    expect(loc.origin + loc.pathname).toBe('http://localhost:3000/settings/gmail');
    expect(loc.searchParams.get('gmail')).toBe('error');
    expect(loc.searchParams.get('reason')).toBe(reason);
  };

  it('no state -> invalid_state', async () => {
    expectRedirect(await request(app).get('/api/gmail/callback?code=abc'), 'invalid_state');
  });

  it('user cancelled at Google -> access_denied', async () => {
    expectRedirect(await request(app).get('/api/gmail/callback?error=access_denied'), 'access_denied');
  });

  it('a valid state without the browser nonce cookie is rejected', async () => {
    const start = await request(app).get('/api/gmail/connect').set('Authorization', 'Bearer t');
    const state = new URL(start.body.url).searchParams.get('state');
    const res = await request(app).get(`/api/gmail/callback?code=abc&state=${encodeURIComponent(state)}`);
    expectRedirect(res, 'invalid_state');
  });

  it('tolerates extra Google parameters', async () => {
    const res = await request(app).get('/api/gmail/callback?error=access_denied&authuser=0&prompt=consent');
    expectRedirect(res, 'access_denied');
  });
});

describe('validation', () => {
  it('PUT /label rejects a bad label id and unknown keys', async () => {
    const auth = { Authorization: 'Bearer t' };
    expect((await request(app).put('/api/gmail/label').set(auth).send({ labelId: '../../x' })).status).toBe(400);
    expect((await request(app).put('/api/gmail/label').set(auth).send({ labelId: 'Label_1', name: 'x' })).status).toBe(400);
    expect((await request(app).put('/api/gmail/label').set(auth).send({})).status).toBe(400);
  });

  it('DELETE /connection only accepts deleteEmailData=true|false', async () => {
    const res = await request(app).delete('/api/gmail/connection?deleteEmailData=yes').set('Authorization', 'Bearer t');
    expect(res.status).toBe(400);
  });
});