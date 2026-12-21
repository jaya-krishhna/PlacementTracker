// Captures the filters the email repository sends to Mongoose and casts them
// with sanitizeFilter + strictQuery ON, so our own operators are proven to
// survive (and not be silently wrapped in $eq). No database needed.
import { describe, it, expect, vi, afterEach } from 'vitest';
import '../../src/config/db.js';
import { EmailEvent } from '../../src/modules/emails/emailEvent.model.js';
import { emailEventRepository } from '../../src/modules/emails/emailEvent.repository.js';

const userId = '6650f0c2a1b2c3d4e5f60718';

/** Returns the filter from the first call of a spy, then restores the real method. */
function captured(spy) {
  const filter = spy.mock.calls[0][0];
  spy.mockRestore();
  return filter;
}

function cast(filter) {
  const q = EmailEvent.find(filter);
  q._castConditions();
  if (q.error()) throw q.error();
  return JSON.parse(JSON.stringify(q.getFilter()));
}

afterEach(() => vi.restoreAllMocks());

describe('emailEventRepository filters', () => {
  it('findExistingMessageIds uses a real $in', async () => {
    const spy = vi.spyOn(EmailEvent, 'find').mockReturnValue({ lean: async () => [] });
    await emailEventRepository.findExistingMessageIds(userId, ['a', 'b']);
    expect(cast(captured(spy))).toEqual({ userId, gmailMessageId: { $in: ['a', 'b'] } });
  });

  it('findDecidableForRule (domain) matches the domain and subdomains via an anchored regex', async () => {
    const spy = vi.spyOn(EmailEvent, 'find').mockReturnValue({ lean: async () => [] });
    await emailEventRepository.findDecidableForRule(userId, { kind: 'domain', value: 'stripe.com' });
    const filter = cast(captured(spy));
    expect(filter.fromDomain).toEqual({ $regex: '(^|\\.)stripe\\.com$' });
    const re = new RegExp(filter.fromDomain.$regex);
    expect(re.test('stripe.com')).toBe(true);
    expect(re.test('mail.stripe.com')).toBe(true);
    expect(re.test('notstripe.com')).toBe(false);
    expect(filter.$or[0]).toEqual({ status: { $in: ['pending_sender', 'queued'] } });
  });

  it('findDecidableForRule (address) is an exact match', async () => {
    const spy = vi.spyOn(EmailEvent, 'find').mockReturnValue({ lean: async () => [] });
    await emailEventRepository.findDecidableForRule(userId, { kind: 'address', value: 'jobs@stripe.com' });
    expect(cast(captured(spy)).fromAddress).toBe('jobs@stripe.com');
  });

  it('claimNext picks queued or failed-with-attempts-left, oldest first, skipping already-tried ids', async () => {
    const spy = vi.spyOn(EmailEvent, 'findOneAndUpdate').mockReturnValue({ lean: async () => null });
    await emailEventRepository.claimNext(userId, { excludeIds: ['6650f0c2a1b2c3d4e5f60719'] });
    const [rawFilter, update, options] = spy.mock.calls[0];
    spy.mockRestore();
    const filter = cast(rawFilter);
    expect(filter.$or).toEqual([{ status: 'queued' }, { status: 'failed', retryCount: { $lt: 3 } }]);
    expect(filter._id).toEqual({ $nin: ['6650f0c2a1b2c3d4e5f60719'] });
    expect(update).toEqual({ $set: { status: 'processing' } });
    expect(options).toMatchObject({ sort: { receivedAt: 1, _id: 1 }, returnDocument: 'before' });
  });

  it('resetForReprocess only allows extracted, failed, needs_review, or AI-ignored emails', async () => {
    const spy = vi.spyOn(EmailEvent, 'findOneAndUpdate').mockReturnValue({ lean: async () => null });
    await emailEventRepository.resetForReprocess(userId, '6650f0c2a1b2c3d4e5f60719');
    const [rawFilter, update] = spy.mock.calls[0];
    spy.mockRestore();
    const filter = cast(rawFilter);
    expect(filter.$or).toEqual([
      { status: { $in: ['extracted', 'failed', 'needs_review'] } },
      { status: 'ignored', aiResult: { $exists: true } },
    ]);
    expect(update.$unset).toEqual({ aiResult: 1, aiMeta: 1 });
  });

  it('setStatusIfDecidable only touches emails still awaiting a sender decision', async () => {
    const spy = vi.spyOn(EmailEvent, 'updateMany').mockResolvedValue({ modifiedCount: 2 });
    const ids = ['6650f0c2a1b2c3d4e5f60719', '6650f0c2a1b2c3d4e5f6071a'];
    await emailEventRepository.setStatusIfDecidable(userId, ids, 'queued');
    const update = spy.mock.calls[0][1];
    const filter = cast(captured(spy));
    expect(filter._id).toEqual({ $in: ids });
    expect(filter.status).toEqual({ $in: ['pending_sender', 'queued', 'ignored'] });
    expect(update).toEqual({ $set: { status: 'queued' } });
  });
});