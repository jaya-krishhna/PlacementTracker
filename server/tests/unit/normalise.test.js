import { describe, it, expect } from 'vitest';
import { companyKey, roleKey } from '../../src/modules/applications/processors/normalise.js';

describe('companyKey', () => {
  it.each([
    ['Stripe, Inc.', 'stripe'],
    ['Stripe', 'stripe'],
    ['STRIPE INC', 'stripe'],
    ['Tata Consultancy Services Pvt. Ltd.', 'tata consultancy services'],
    ['Infosys Limited', 'infosys'],
    ['Zoho Corp', 'zoho'],
    ['Acme Technologies Private Limited', 'acme'],
    ['The Walt Disney Company', 'walt disney company'],
    ['Foo LLC', 'foo'],
    ['  Café   Coffee  Day ', 'cafe coffee day'],
  ])('%s -> %s', (input, expected) => {
    expect(companyKey(input)).toBe(expected);
  });

  it('"Stripe, Inc." and "Stripe" produce the same key', () => {
    expect(companyKey('Stripe, Inc.')).toBe(companyKey('Stripe'));
  });

  it('keeps the words when the name is only suffixes, and returns null for empty', () => {
    expect(companyKey('The Limited')).toBe('the limited');
    expect(companyKey('')).toBeNull();
    expect(companyKey(null)).toBeNull();
    expect(companyKey(' ,. ')).toBeNull();
  });
});

describe('roleKey', () => {
  it('the three examples from the plan produce the same key', () => {
    const a = roleKey('Software Engineer');
    expect(a).toBe('engineer software');
    expect(roleKey('Software Engineer, Intern')).toBe(a);
    expect(roleKey('Summer 2027 Intern - Software Engineer')).toBe(a);
  });

  it.each([
    ['Software Engineering Internship', 'engineering software'],
    ['New Grad Software Engineer 2026', 'engineer software'],
    ['Entry-Level Data Analyst', 'analyst data'],
    ['Graduate Trainee - Data Analyst', 'analyst data'],
    ['Fresher Backend Developer', 'backend developer'],
    ['Software Engineer (Req #123456)', 'engineer software'],
    ['Software Engineer - R0123456', 'engineer software'],
    ['JR0042 Software Engineer', 'engineer software'],
    ['Fall 2026 Winter Spring Intern Product Manager', 'manager product'],
    ['Engineer Software Engineer', 'engineer software'], // set: duplicates removed
    ['C++ Developer', 'c++ developer'],
    ['C# Developer', 'c# developer'],
  ])('%s -> %s', (input, expected) => {
    expect(roleKey(input)).toBe(expected);
  });

  it('a different role at the same company gives a different key', () => {
    expect(roleKey('Data Scientist')).not.toBe(roleKey('Software Engineer'));
  });

  it('returns null when nothing meaningful is left', () => {
    expect(roleKey('Summer Intern 2027')).toBeNull();
    expect(roleKey('')).toBeNull();
    expect(roleKey(undefined)).toBeNull();
  });
});