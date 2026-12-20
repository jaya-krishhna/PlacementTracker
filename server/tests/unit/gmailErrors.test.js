import { describe, it, expect } from 'vitest';
import { toGmailError, GmailError } from '../../src/modules/gmail/gmail.errors.js';

describe('toGmailError', () => {
  it.each([
    [{ response: { status: 400, data: { error: 'invalid_grant' } } }, 'invalid_grant'],
    [{ message: 'invalid_grant' }, 'invalid_grant'],
    [{ status: 404 }, 'not_found'],
    [{ response: { status: 404 } }, 'not_found'],
    [{ code: 403 }, 'forbidden'],
    [{ status: 401 }, 'forbidden'],
    [{ status: 429 }, 'rate_limited'],
    [{ status: 503 }, 'unavailable'],
    [{ code: 'ETIMEDOUT' }, 'unavailable'],
    [{ status: 400 }, 'unknown'],
    [new Error('boom'), 'unknown'],
  ])('%j -> %s', (input, reason) => {
    const err = toGmailError(input);
    expect(err).toBeInstanceOf(GmailError);
    expect(err.reason).toBe(reason);
  });

  it('never copies response data into the message', () => {
    const err = toGmailError({ status: 400, response: { data: { access_token: 'ya29.secret' } } });
    expect(err.message).not.toContain('ya29');
  });

  it('passes GmailError through unchanged', () => {
    const original = new GmailError('not_found');
    expect(toGmailError(original)).toBe(original);
  });
});