// Full auth flow against a real MongoDB.
// Default: an in-memory MongoDB (mongodb-memory-server, downloads a binary on first run).
// Alternative: set MONGO_TEST_URI to a dedicated TEST database, e.g.
//   MONGO_TEST_URI="mongodb://pt_app:<pw>@127.0.0.1:27017/placement_tracker_test?authSource=placement_tracker" npm test
// The test database is DROPPED at the end, so never point this at real data.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { createHash } from 'node:crypto';
import { connectDb, disconnectDb } from '../../src/config/db.js';
import { createApp } from '../../src/app.js';
import { RefreshToken } from '../../src/modules/auth/refreshToken.model.js';
import { User } from '../../src/modules/users/user.model.js';

let memoryServer;
let app;

const PASSWORD = 'correct-horse-battery';

function refreshCookieFrom(res) {
  const raw = (res.headers['set-cookie'] ?? []).find((c) => c.startsWith('pt_refresh='));
  return raw ? raw.split(';')[0] : null; // "pt_refresh=<token>"
}

async function registerAndLogin(email) {
  await request(app).post('/api/auth/register').send({ email, password: PASSWORD }).expect(201);
  const res = await request(app).post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
  return { accessToken: res.body.accessToken, cookie: refreshCookieFrom(res), res };
}

beforeAll(async () => {
  let uri = process.env.MONGO_TEST_URI;
  if (!uri) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri('placement_tracker_test');
  }
  await connectDb(uri);
});

afterAll(async () => {
  await mongoose.connection.dropDatabase().catch(() => {});
  await disconnectDb();
  await memoryServer?.stop();
});

beforeEach(async () => {
  app = createApp(); // fresh rate-limit stores per test
  await Promise.all([User.deleteMany({}), RefreshToken.deleteMany({})]);
});

describe('register', () => {
  it('creates a user, lower-cases the email and never returns the hash', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: '  Student@Example.COM ', password: PASSWORD });
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('student@example.com');
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2/);

    const stored = await User.findOne({ email: 'student@example.com' }).select('+passwordHash').lean();
    expect(stored.passwordHash.startsWith('$argon2id$')).toBe(true);
  });

  it('rejects a duplicate email with 409 EMAIL_TAKEN', async () => {
    await request(app).post('/api/auth/register').send({ email: 'dup@example.com', password: PASSWORD });
    const res = await request(app).post('/api/auth/register').send({ email: 'DUP@example.com', password: PASSWORD });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });
});

describe('login', () => {
  it('returns an access token and sets a hardened refresh cookie', async () => {
    const { accessToken, res } = await registerAndLogin('login@example.com');
    expect(accessToken).toBeTypeOf('string');
    expect(res.body.tokenType).toBe('Bearer');
    expect(res.body.expiresIn).toBe(900);
    const setCookie = res.headers['set-cookie'].join(';');
    expect(setCookie).toMatch(/pt_refresh=/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    expect(setCookie).toMatch(/Path=\/api\/auth/);
    expect(res.body.refreshToken).toBeUndefined(); // never in JSON
  });

  it('stores only the SHA-256 hash of the refresh token', async () => {
    const { cookie } = await registerAndLogin('hash@example.com');
    const token = cookie.split('=')[1];
    const docs = await RefreshToken.find({}).lean();
    expect(docs).toHaveLength(1);
    expect(docs[0].tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(JSON.stringify(docs)).not.toContain(token);
  });

  it('gives the same generic error for unknown email and wrong password', async () => {
    await request(app).post('/api/auth/register').send({ email: 'real@example.com', password: PASSWORD });
    const wrongPw = await request(app).post('/api/auth/login').send({ email: 'real@example.com', password: 'nope-nope' });
    const unknown = await request(app).post('/api/auth/login').send({ email: 'ghost@example.com', password: 'nope-nope' });
    expect(wrongPw.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrongPw.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(wrongPw.body.error.message).toBe(unknown.body.error.message);
  });

  it('returns 429 with Retry-After after repeated bad logins', async () => {
    await request(app).post('/api/auth/register').send({ email: 'brute@example.com', password: PASSWORD });
    for (let i = 0; i < 10; i++) {
      const r = await request(app).post('/api/auth/login').send({ email: 'brute@example.com', password: 'wrong-pass' });
      expect(r.status).toBe(401);
    }
    const blocked = await request(app).post('/api/auth/login').send({ email: 'brute@example.com', password: 'wrong-pass' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });
});

describe('me', () => {
  it('returns the current user with a valid Bearer token', async () => {
    const { accessToken } = await registerAndLogin('me@example.com');
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('me@example.com');
  });
});

describe('refresh rotation and reuse detection', () => {
  it('rotates the token, rejects the old one, and revokes the family on reuse', async () => {
    const { cookie: first } = await registerAndLogin('rotate@example.com');

    const r1 = await request(app).post('/api/auth/refresh').set('Cookie', first);
    expect(r1.status).toBe(200);
    expect(r1.body.accessToken).toBeTypeOf('string');
    const second = refreshCookieFrom(r1);
    expect(second).not.toBe(first);

    // Old token is now rejected AND treated as theft
    const reuse = await request(app).post('/api/auth/refresh').set('Cookie', first);
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    // ...which revoked the whole family, including the newest token
    const afterRevoke = await request(app).post('/api/auth/refresh').set('Cookie', second);
    expect(afterRevoke.status).toBe(401);

    const active = await RefreshToken.countDocuments({ revokedAt: null });
    expect(active).toBe(0);
  });

  it('records replacedByHash on rotation', async () => {
    const { cookie } = await registerAndLogin('chain@example.com');
    const r = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    const newToken = refreshCookieFrom(r).split('=')[1];
    const oldHash = createHash('sha256').update(cookie.split('=')[1]).digest('hex');
    const old = await RefreshToken.findOne({ tokenHash: oldHash }).lean();
    expect(old.revokedAt).not.toBeNull();
    expect(old.replacedByHash).toBe(createHash('sha256').update(newToken).digest('hex'));
  });

  it('a reused token only revokes its own family, not other logins', async () => {
    const { cookie: loginA } = await registerAndLogin('two@example.com');
    const resB = await request(app).post('/api/auth/login').send({ email: 'two@example.com', password: PASSWORD });
    const loginB = refreshCookieFrom(resB);

    await request(app).post('/api/auth/refresh').set('Cookie', loginA).expect(200);
    await request(app).post('/api/auth/refresh').set('Cookie', loginA).expect(401); // reuse in family A

    const stillOk = await request(app).post('/api/auth/refresh').set('Cookie', loginB);
    expect(stillOk.status).toBe(200);
  });
});

describe('logout', () => {
  it('revokes the current family and clears the cookie', async () => {
    const { cookie } = await registerAndLogin('out@example.com');
    const res = await request(app).post('/api/auth/logout').set('Cookie', cookie);
    expect(res.status).toBe(204);
    expect(res.headers['set-cookie'].join(';')).toMatch(/pt_refresh=;/);
    const after = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(after.status).toBe(401);
  });

  it('logout-all invalidates existing access tokens and every refresh token', async () => {
    const { accessToken, cookie: c1 } = await registerAndLogin('all@example.com');
    const second = await request(app).post('/api/auth/login').send({ email: 'all@example.com', password: PASSWORD });
    const c2 = refreshCookieFrom(second);

    await request(app).post('/api/auth/logout-all').set('Authorization', `Bearer ${accessToken}`).expect(204);

    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`);
    expect(me.status).toBe(401);
    expect(me.body.error.code).toBe('TOKEN_REVOKED');
    await request(app).post('/api/auth/refresh').set('Cookie', c1).expect(401);
    await request(app).post('/api/auth/refresh').set('Cookie', c2).expect(401);

    const user = await User.findOne({ email: 'all@example.com' }).lean();
    expect(user.tokenVersion).toBe(1);
  });
});
