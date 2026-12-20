// Applications CRUD, per-user isolation, list features and dashboard numbers
// against a real MongoDB (see tests/helpers/testDb.js).
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { Application } from '../../src/modules/applications/application.model.js';
import { startTestDb, stopTestDb, clearCollections } from '../helpers/testDb.js';

let app;
const PASSWORD = 'correct-horse-battery';

async function loginAs(email) {
  await request(app).post('/api/auth/register').send({ email, password: PASSWORD }).expect(201);
  const res = await request(app).post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
  return { Authorization: `Bearer ${res.body.accessToken}` };
}

function createApp_(auth, body) {
  return request(app).post('/api/applications').set(auth).send(body);
}

const isoInDays = (days) => new Date(Date.now() + days * 24 * 3600 * 1000).toISOString();

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(async () => {
  app = createApp();
  await clearCollections();
});

describe('create / read / update / delete', () => {
  it('creates an application with computed keys, inferred type and tz-aware dates', async () => {
    const auth = await loginAs('crud@example.com');
    const res = await createApp_(auth, {
      companyName: 'Stripe, Inc.',
      role: 'Software Engineer Intern',
      appliedDate: '2026-03-14',
      status: 'APPLIED',
      nextAt: '2026-03-20T15:00:00+05:30',
      nextType: 'assessment deadline',
    });
    expect(res.status).toBe(201);
    const a = res.body.application;
    expect(a.source).toBe('manual');
    expect(a.employmentType).toBe('internship');
    expect(a.appliedDate).toBe('2026-03-13T18:30:00.000Z'); // midnight Asia/Kolkata
    expect(a.nextAt).toBe('2026-03-20T09:30:00.000Z');
    expect(a.nextAtHasTime).toBe(true);
    expect(a).not.toHaveProperty('userId');
    expect(a).not.toHaveProperty('companyKey');

    const stored = await Application.findById(a.id).lean();
    expect(stored.companyKey).toBe('stripe');
    expect(stored.roleKey).toBe('engineer software');
    expect(stored.createdFromEmailEventId).toBeNull();
  });

  it('gets, patches (recomputing keys) and deletes', async () => {
    const auth = await loginAs('edit@example.com');
    const { body } = await createApp_(auth, { companyName: 'Acme', appliedDate: '2026-03-01', status: 'APPLIED' });
    const id = body.application.id;

    const got = await request(app).get(`/api/applications/${id}`).set(auth);
    expect(got.status).toBe(200);
    expect(got.body.application.companyName).toBe('Acme');

    const patched = await request(app)
      .patch(`/api/applications/${id}`)
      .set(auth)
      .send({ companyName: 'Acme Technologies Pvt Ltd', role: 'Data Analyst', status: 'INTERVIEW', nextAt: '2026-03-25', notes: 'Bring portfolio' });
    expect(patched.status).toBe(200);
    expect(patched.body.application.status).toBe('INTERVIEW');
    expect(patched.body.application.nextAtHasTime).toBe(false);
    expect(patched.body.application.notes).toBe('Bring portfolio');
    const stored = await Application.findById(id).lean();
    expect(stored.companyKey).toBe('acme');
    expect(stored.roleKey).toBe('analyst data');

    const cleared = await request(app).patch(`/api/applications/${id}`).set(auth).send({ notes: null, role: null });
    expect(cleared.body.application.notes).toBeNull();
    expect((await Application.findById(id).lean()).roleKey).toBeNull();

    await request(app).delete(`/api/applications/${id}`).set(auth).expect(204);
    await request(app).get(`/api/applications/${id}`).set(auth).expect(404);
    await request(app).delete(`/api/applications/${id}`).set(auth).expect(404);
  });

  it('a terminal status clears deadline and action fields', async () => {
    const auth = await loginAs('terminal@example.com');
    const { body } = await createApp_(auth, {
      companyName: 'Acme',
      appliedDate: '2026-03-01',
      status: 'INTERVIEW',
      nextAt: isoInDays(3),
      actionRequired: true,
      actionNote: 'Confirm slot',
    });
    const res = await request(app)
      .patch(`/api/applications/${body.application.id}`)
      .set(auth)
      .send({ status: 'REJECTED', rejectionReason: 'Not a fit' });
    const a = res.body.application;
    expect(a.status).toBe('REJECTED');
    expect(a.nextAt).toBeNull();
    expect(a.actionRequired).toBe(false);
    expect(a.actionNote).toBeNull();
    expect(a.rejectionReason).toBe('Not a fit');
  });
});

describe('per-user isolation', () => {
  it('one user cannot see, edit or delete another user\'s application', async () => {
    const alice = await loginAs('alice@example.com');
    const bob = await loginAs('bob@example.com');
    const { body } = await createApp_(alice, { companyName: 'Secret Co', appliedDate: '2026-03-01', status: 'APPLIED' });
    const id = body.application.id;

    expect((await request(app).get(`/api/applications/${id}`).set(bob)).status).toBe(404);
    expect((await request(app).patch(`/api/applications/${id}`).set(bob).send({ status: 'REJECTED' })).status).toBe(404);
    expect((await request(app).delete(`/api/applications/${id}`).set(bob)).status).toBe(404);

    const bobList = await request(app).get('/api/applications').set(bob);
    expect(bobList.body.total).toBe(0);
    const bobDash = await request(app).get('/api/dashboard/summary').set(bob);
    expect(bobDash.body.total).toBe(0);

    const stillThere = await request(app).get(`/api/applications/${id}`).set(alice);
    expect(stillThere.body.application.status).toBe('APPLIED');
  });
});

describe('list', () => {
  it('searches company and role, filters by status, sorts and paginates', async () => {
    const auth = await loginAs('list@example.com');
    const rows = [
      ['Stripe', 'Software Engineer', 'APPLIED', '2026-01-05'],
      ['Google', 'Data Scientist', 'INTERVIEW', '2026-01-03'],
      ['Amazon', 'SDE Intern', 'REJECTED', '2026-01-04'],
      ['Zoho', 'Software Developer', 'APPLIED', '2026-01-01'],
      ['Atlassian', 'Product Manager', 'TEST', '2026-01-02'],
    ];
    for (const [companyName, role, status, appliedDate] of rows) {
      await createApp_(auth, { companyName, role, status, appliedDate }).expect(201);
    }

    const search = await request(app).get('/api/applications?q=software').set(auth);
    expect(search.body.items.map((a) => a.companyName).sort()).toEqual(['Stripe', 'Zoho']);

    const byCompany = await request(app).get('/api/applications?q=goo').set(auth);
    expect(byCompany.body.items.map((a) => a.companyName)).toEqual(['Google']);

    const regexChars = await request(app).get('/api/applications?q=.*').set(auth);
    expect(regexChars.body.total).toBe(0); // treated literally, not as a regex

    const applied = await request(app).get('/api/applications?status=APPLIED').set(auth);
    expect(applied.body.total).toBe(2);

    const sorted = await request(app).get('/api/applications?sort=companyName').set(auth);
    expect(sorted.body.items.map((a) => a.companyName)).toEqual(['Amazon', 'Atlassian', 'Google', 'Stripe', 'Zoho']);

    const byDate = await request(app).get('/api/applications?sort=-appliedDate').set(auth);
    expect(byDate.body.items[0].companyName).toBe('Stripe');

    const page1 = await request(app).get('/api/applications?sort=companyName&limit=2&page=1').set(auth);
    const page3 = await request(app).get('/api/applications?sort=companyName&limit=2&page=3').set(auth);
    expect(page1.body).toMatchObject({ page: 1, limit: 2, total: 5, totalPages: 3 });
    expect(page1.body.items.map((a) => a.companyName)).toEqual(['Amazon', 'Atlassian']);
    expect(page3.body.items.map((a) => a.companyName)).toEqual(['Zoho']);
  });
});

describe('dashboard summary', () => {
  it('counts per status, action-required and upcoming deadlines within 14 days', async () => {
    const auth = await loginAs('dash@example.com');
    const base = { appliedDate: '2026-01-01' };
    await createApp_(auth, { ...base, companyName: 'A', status: 'APPLIED' });
    await createApp_(auth, { ...base, companyName: 'B', status: 'APPLIED', actionRequired: true });
    await createApp_(auth, { ...base, companyName: 'C', status: 'INTERVIEW', nextAt: isoInDays(2) });
    await createApp_(auth, { ...base, companyName: 'D', status: 'TEST', nextAt: isoInDays(10), actionRequired: true });
    await createApp_(auth, { ...base, companyName: 'E', status: 'SCREENING', nextAt: isoInDays(20) }); // outside window
    await createApp_(auth, { ...base, companyName: 'F', status: 'APPLIED', nextAt: isoInDays(-3) }); // past
    await createApp_(auth, { ...base, companyName: 'G', status: 'REJECTED', nextAt: isoInDays(1), actionRequired: true }); // terminal clears

    const res = await request(app).get('/api/dashboard/summary').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(7);
    expect(res.body.byStatus).toEqual({
      APPLIED: 3,
      SCREENING: 1,
      TEST: 1,
      INTERVIEW: 1,
      ACCEPTED: 0,
      REJECTED: 1,
      WITHDRAWN: 0,
    });
    expect(res.body.actionRequired).toBe(2);
    expect(res.body.upcomingWindowDays).toBe(14);
    expect(res.body.upcomingDeadlines.map((d) => d.companyName)).toEqual(['C', 'D']);
  });

  it('a date-only deadline for today still appears', async () => {
    const auth = await loginAs('today@example.com');
    const todayInKolkata = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    await createApp_(auth, { companyName: 'Today Co', appliedDate: '2026-01-01', status: 'TEST', nextAt: todayInKolkata }).expect(201);
    const res = await request(app).get('/api/dashboard/summary').set(auth);
    expect(res.body.upcomingDeadlines.map((d) => d.companyName)).toEqual(['Today Co']);
    expect(res.body.upcomingDeadlines[0].nextAtHasTime).toBe(false);
  });
});