// Checks that the filters we build survive mongoose casting with sanitizeFilter ON.
// (Without mongoose.trusted(), `$regex`/`$in` get wrapped in `$eq` and match nothing.)
// Runs without a database: we only cast the query, never execute it.
import { describe, it, expect } from 'vitest';
import '../../src/config/db.js'; // applies sanitizeFilter + strictQuery
import { Application } from '../../src/modules/applications/application.model.js';
import { buildListQuery } from '../../src/modules/applications/application.repository.js';

const userId = '6650f0c2a1b2c3d4e5f60718';

function castFilter(filter) {
  const q = Application.find(filter);
  q._castConditions();
  if (q.error()) throw q.error();
  return JSON.parse(JSON.stringify(q.getFilter()));
}

describe('buildListQuery', () => {
  it('search keeps a real $regex on companyName and role, escaped and case-insensitive', () => {
    const { filter } = buildListQuery(userId, { q: 'Stripe (US)' });
    const cast = castFilter(filter);
    expect(cast.userId).toBe(userId);
    expect(cast.$or).toEqual([
      { companyName: { $regex: 'Stripe \\(US\\)', $options: 'i' } },
      { role: { $regex: 'Stripe \\(US\\)', $options: 'i' } },
    ]);
  });

  it('status filter is a plain equality', () => {
    const cast = castFilter(buildListQuery(userId, { status: 'INTERVIEW' }).filter);
    expect(cast).toEqual({ userId, status: 'INTERVIEW' });
  });

  it('a user-supplied operator object never reaches MongoDB as an operator', () => {
    // sanitizeFilter wraps it in $eq, and casting that object to a string fails.
    expect(() => castFilter({ userId, status: { $ne: 'APPLIED' } })).toThrowError(/Cast to string failed/);
  });

  it('sort maps to a Mongo sort with an _id tie-breaker and a safe default', () => {
    expect(buildListQuery(userId, { sort: 'companyName' }).sort).toEqual({ companyName: 1, _id: -1 });
    expect(buildListQuery(userId, { sort: '-nextAt' }).sort).toEqual({ nextAt: -1, _id: -1 });
    expect(buildListQuery(userId, {}).sort).toEqual({ updatedAt: -1, _id: -1 });
    expect(buildListQuery(userId, { sort: 'bogus' }).sort).toEqual({ updatedAt: -1, _id: -1 });
  });

  it('upcoming-deadline style range filters survive casting when trusted', async () => {
    const mongoose = (await import('mongoose')).default;
    const from = new Date('2026-03-14T00:00:00Z');
    const cast = castFilter({
      userId,
      nextAt: mongoose.trusted({ $gte: from, $lte: from }),
      status: mongoose.trusted({ $nin: ['REJECTED'] }),
    });
    expect(cast.nextAt).toEqual({ $gte: from.toISOString(), $lte: from.toISOString() });
    expect(cast.status).toEqual({ $nin: ['REJECTED'] });
  });
});