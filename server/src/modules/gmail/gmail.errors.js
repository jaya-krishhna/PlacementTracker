// Typed errors raised by gmail.client. They describe what went wrong at
// Google, not HTTP; the service decides how to respond.
export class GmailError extends Error {
  /** @param {'invalid_grant'|'not_found'|'forbidden'|'rate_limited'|'unavailable'|'unknown'} reason */
  constructor(reason, message = `Gmail API error: ${reason}`) {
    super(message);
    this.name = 'GmailError';
    this.reason = reason;
  }
}

/**
 * Maps an error thrown by googleapis (gaxios) to a GmailError. Pure; exported for tests.
 * Never copies response bodies, tokens or headers into the message.
 */
export function toGmailError(err) {
  if (err instanceof GmailError) return err;
  const status = Number(err?.status ?? err?.code ?? err?.response?.status);
  const oauthError = err?.response?.data?.error;
  const message = typeof err?.message === 'string' ? err.message : '';

  if (oauthError === 'invalid_grant' || message.includes('invalid_grant')) {
    return new GmailError('invalid_grant');
  }
  if (status === 404) return new GmailError('not_found');
  if (status === 401 || status === 403) return new GmailError('forbidden');
  if (status === 429) return new GmailError('rate_limited');
  if (status >= 500 || ['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN'].includes(err?.code)) {
    return new GmailError('unavailable');
  }
  return new GmailError('unknown');
}