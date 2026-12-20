import { describe, it, expect } from 'vitest';
import { parseFrom } from '../../src/modules/senders/processors/parseFrom.js';
import {
  resolveSenderStatus,
  domainCovers,
  emailStatusFor,
} from '../../src/modules/senders/processors/resolveStatus.js';
import { isFreeMailDomain } from '../../src/modules/senders/processors/freeMailDomains.js';
import { buildEmailRecord, detectedSenderEntries } from '../../src/modules/emails/sync.service.js';
import { tryAcquire, release, isHeld } from '../../src/common/utils/userLock.js';

describe('parseFrom', () => {
  it.each([
    ['"Stripe Recruiting" <jobs@mail.stripe.com>', 'jobs@mail.stripe.com', 'mail.stripe.com', 'Stripe Recruiting'],
    ['Stripe Recruiting <Jobs@Stripe.COM>', 'jobs@stripe.com', 'stripe.com', 'Stripe Recruiting'],
    ['jobs@stripe.com', 'jobs@stripe.com', 'stripe.com', null],
    ['<no-reply@myworkday.com>', 'no-reply@myworkday.com', 'myworkday.com', null],
    ['"Doe, Jane (HR)" <jane.doe@acme.co.in>', 'jane.doe@acme.co.in', 'acme.co.in', 'Doe, Jane (HR)'],
    ['jobs@stripe.com (Stripe Jobs)', 'jobs@stripe.com', 'stripe.com', 'Stripe Jobs'],
    ['"Quoted \\"Name\\"" <a+tag@x.io>', 'a+tag@x.io', 'x.io', 'Quoted "Name"'],
  ])('%s', (header, address, domain, name) => {
    expect(parseFrom(header)).toEqual({ address, domain, name });
  });

  it.each(['', 'Undisclosed recipients', 'Name <not-an-email>', '<@stripe.com>', 'a@localhost', null])(
    'returns null for %j',
    (header) => {
      expect(parseFrom(header)).toBeNull();
    },
  );
});

describe('domainCovers', () => {
  it('covers the domain itself and its subdomains only', () => {
    expect(domainCovers('stripe.com', 'stripe.com')).toBe(true);
    expect(domainCovers('stripe.com', 'mail.stripe.com')).toBe(true);
    expect(domainCovers('stripe.com', 'a.b.stripe.com')).toBe(true);
    expect(domainCovers('stripe.com', 'notstripe.com')).toBe(false);
    expect(domainCovers('stripe.com', 'stripe.com.evil.io')).toBe(false);
    expect(domainCovers('mail.stripe.com', 'stripe.com')).toBe(false);
  });
});

describe('resolveSenderStatus precedence', () => {
  const sender = { address: 'jobs@mail.stripe.com', domain: 'mail.stripe.com' };
  const rule = (kind, value, status) => ({ kind, value, status });

  it.each([
    ['no rules', [], 'pending'],
    ['only pending rules', [rule('address', 'jobs@mail.stripe.com', 'pending'), rule('domain', 'mail.stripe.com', 'pending')], 'pending'],
    ['approved domain', [rule('domain', 'mail.stripe.com', 'approved')], 'approved'],
    ['approved parent domain covers subdomain', [rule('domain', 'stripe.com', 'approved')], 'approved'],
    ['address rule beats domain rule (exclude address, approve domain)', [rule('domain', 'stripe.com', 'approved'), rule('address', 'jobs@mail.stripe.com', 'excluded')], 'excluded'],
    ['address rule beats domain rule (approve address, exclude domain)', [rule('domain', 'stripe.com', 'excluded'), rule('address', 'jobs@mail.stripe.com', 'approved')], 'approved'],
    ['exclusion beats approval at domain level', [rule('domain', 'stripe.com', 'approved'), rule('domain', 'mail.stripe.com', 'excluded')], 'excluded'],
    ['pending address does not override approved domain', [rule('address', 'jobs@mail.stripe.com', 'pending'), rule('domain', 'stripe.com', 'approved')], 'approved'],
    ['unrelated rules ignored', [rule('domain', 'google.com', 'approved'), rule('address', 'x@mail.stripe.com', 'approved')], 'pending'],
  ])('%s', (_name, rules, expected) => {
    expect(resolveSenderStatus(rules, sender)).toBe(expected);
  });

  it('maps sender status to the email status', () => {
    expect(emailStatusFor('approved')).toBe('queued');
    expect(emailStatusFor('excluded')).toBe('ignored');
    expect(emailStatusFor('pending')).toBe('pending_sender');
  });
});

describe('free-mail domains', () => {
  it('recognises personal providers but not company domains', () => {
    expect(isFreeMailDomain('gmail.com')).toBe(true);
    expect(isFreeMailDomain('OUTLOOK.COM')).toBe(true);
    expect(isFreeMailDomain('stripe.com')).toBe(false);
    expect(isFreeMailDomain('zoho.com')).toBe(false); // a company that hires
  });
});

describe('buildEmailRecord / detectedSenderEntries', () => {
  const meta = (id, from, extra = {}) => ({ id, threadId: `t-${id}`, internalDate: 1767225600000, from, subject: 'Hi', date: '', ...extra });

  it('builds a record with the resolved status and the email\'s own date', () => {
    const rec = buildEmailRecord(meta('m1', 'Stripe <jobs@stripe.com>'), [{ kind: 'domain', value: 'stripe.com', status: 'approved' }]);
    expect(rec).toMatchObject({
      gmailMessageId: 'm1',
      threadId: 't-m1',
      fromAddress: 'jobs@stripe.com',
      fromDomain: 'stripe.com',
      status: 'queued',
    });
    expect(rec.receivedAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('falls back to the Date header, and ignores unparseable senders', () => {
    const rec = buildEmailRecord(meta('m2', 'a@b.com', { internalDate: null, date: 'Thu, 1 Jan 2026 10:00:00 +0530' }), []);
    expect(rec.receivedAt.toISOString()).toBe('2026-01-01T04:30:00.000Z');
    expect(rec.status).toBe('pending_sender');
    const bad = buildEmailRecord(meta('m3', 'nobody'), []);
    expect(bad).toMatchObject({ fromAddress: null, status: 'ignored', error: 'Unparseable From header' });
  });

  it('detects address AND domain rules, but no domain rule for personal mail', () => {
    const entries = detectedSenderEntries([
      { fromAddress: 'jobs@mail.stripe.com', fromDomain: 'mail.stripe.com' },
      { fromAddress: 'jobs@mail.stripe.com', fromDomain: 'mail.stripe.com' },
      { fromAddress: 'hr@mail.stripe.com', fromDomain: 'mail.stripe.com' },
      { fromAddress: 'recruiter.jane@gmail.com', fromDomain: 'gmail.com' },
      { fromAddress: null, fromDomain: null },
    ]);
    const byKey = Object.fromEntries(entries.map((e) => [`${e.kind}|${e.value}`, e.count]));
    expect(byKey).toEqual({
      'address|jobs@mail.stripe.com': 2,
      'address|hr@mail.stripe.com': 1,
      'domain|mail.stripe.com': 3,
      'address|recruiter.jane@gmail.com': 1,
    });
  });
});

describe('userLock', () => {
  it('allows one holder per key', () => {
    expect(tryAcquire('sync:u1')).toBe(true);
    expect(tryAcquire('sync:u1')).toBe(false);
    expect(tryAcquire('sync:u2')).toBe(true);
    release('sync:u1');
    expect(isHeld('sync:u1')).toBe(false);
    expect(tryAcquire('sync:u1')).toBe(true);
    release('sync:u1');
    release('sync:u2');
  });
});