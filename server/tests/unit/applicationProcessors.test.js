import { describe, it, expect } from 'vitest';
import {
  inferEmploymentType,
  employmentTypesConflict,
} from '../../src/modules/applications/processors/employmentType.js';
import {
  parseDateInput,
  zonedMidnightToUtc,
  startOfDayInZone,
} from '../../src/modules/applications/processors/dates.js';
import { isTerminal, terminalOverrides } from '../../src/modules/applications/processors/statusRules.js';
import { toApplicationResponse } from '../../src/modules/applications/processors/toResponse.js';

describe('inferEmploymentType', () => {
  it.each([
    ['Software Engineer Intern', 'internship'],
    ['Summer Internship - SDE', 'internship'],
    ['Full-Time Software Engineer', 'full_time'],
    ['Software Engineer (Full time)', 'full_time'],
    ['Fulltime Analyst', 'full_time'],
    ['Graduate Engineer Trainee', 'unknown'], // trainee is often full-time: never guessed
    ['Software Engineer', 'unknown'],
    ['International Sales', 'unknown'], // "intern" must be a whole word
    [null, 'unknown'],
  ])('%s -> %s', (input, expected) => {
    expect(inferEmploymentType(input)).toBe(expected);
  });
});

describe('employmentTypesConflict', () => {
  it('conflicts only when both are known and different', () => {
    expect(employmentTypesConflict('internship', 'full_time')).toBe(true);
    expect(employmentTypesConflict('full_time', 'internship')).toBe(true);
    expect(employmentTypesConflict('internship', 'internship')).toBe(false);
    expect(employmentTypesConflict('unknown', 'full_time')).toBe(false);
    expect(employmentTypesConflict('internship', 'unknown')).toBe(false);
    expect(employmentTypesConflict(undefined, 'internship')).toBe(false);
  });
});

describe('dates', () => {
  it('date-only input is midnight in the zone (Asia/Kolkata = previous day 18:30Z)', () => {
    const r = parseDateInput('2026-03-14', 'Asia/Kolkata');
    expect(r.hasTime).toBe(false);
    expect(r.date.toISOString()).toBe('2026-03-13T18:30:00.000Z');
  });

  it('date-time with offset keeps the exact instant', () => {
    const r = parseDateInput('2026-03-14T15:00:00+05:30', 'Asia/Kolkata');
    expect(r.hasTime).toBe(true);
    expect(r.date.toISOString()).toBe('2026-03-14T09:30:00.000Z');
    expect(parseDateInput('2026-03-14T09:30:00Z', 'Asia/Kolkata').date.toISOString()).toBe(
      '2026-03-14T09:30:00.000Z',
    );
  });

  it('handles DST zones on both sides of the change', () => {
    // New York: EST (-05:00) before 8 Mar 2026, EDT (-04:00) after.
    expect(zonedMidnightToUtc(2026, 3, 1, 'America/New_York').toISOString()).toBe('2026-03-01T05:00:00.000Z');
    expect(zonedMidnightToUtc(2026, 3, 9, 'America/New_York').toISOString()).toBe('2026-03-09T04:00:00.000Z');
    expect(zonedMidnightToUtc(2026, 6, 1, 'UTC').toISOString()).toBe('2026-06-01T00:00:00.000Z');
  });

  it('rejects impossible calendar dates and returns null for null', () => {
    expect(() => parseDateInput('2026-02-30', 'Asia/Kolkata')).toThrow(RangeError);
    expect(parseDateInput(null, 'Asia/Kolkata')).toBeNull();
    expect(parseDateInput(undefined, 'Asia/Kolkata')).toBeNull();
  });

  it('startOfDayInZone uses the zone, not UTC', () => {
    // 20:00Z on 14 Mar is already 15 Mar 01:30 in Kolkata.
    const start = startOfDayInZone(new Date('2026-03-14T20:00:00Z'), 'Asia/Kolkata');
    expect(start.toISOString()).toBe('2026-03-14T18:30:00.000Z');
  });
});

describe('status rules', () => {
  it('knows the terminal statuses', () => {
    for (const s of ['ACCEPTED', 'REJECTED', 'WITHDRAWN']) expect(isTerminal(s)).toBe(true);
    for (const s of ['APPLIED', 'SCREENING', 'TEST', 'INTERVIEW']) expect(isTerminal(s)).toBe(false);
  });

  it('terminal status clears deadline and action fields; others change nothing', () => {
    expect(terminalOverrides('REJECTED')).toEqual({
      nextAt: null,
      nextAtHasTime: false,
      nextType: null,
      actionRequired: false,
      actionNote: null,
    });
    expect(terminalOverrides('INTERVIEW')).toEqual({});
  });
});

describe('toApplicationResponse', () => {
  it('hides internal fields and serialises dates and ids', () => {
    const out = toApplicationResponse({
      id: 'abc',
      userId: 'secret-owner',
      companyName: 'Stripe',
      companyKey: 'stripe',
      roleKey: 'engineer software',
      employmentType: 'unknown',
      appliedDate: new Date('2026-03-13T18:30:00Z'),
      mode: 'Unknown',
      status: 'APPLIED',
      source: 'manual',
      lastEmailEventId: { toString: () => '6650f0c2a1b2c3d4e5f60718' },
      createdAt: new Date('2026-03-14T00:00:00Z'),
      updatedAt: new Date('2026-03-14T00:00:00Z'),
    });
    expect(out).not.toHaveProperty('userId');
    expect(out).not.toHaveProperty('companyKey');
    expect(out).not.toHaveProperty('roleKey');
    expect(out.appliedDate).toBe('2026-03-13T18:30:00.000Z');
    expect(out.nextAt).toBeNull();
    expect(out.lastEmailEventId).toBe('6650f0c2a1b2c3d4e5f60718');
  });
});