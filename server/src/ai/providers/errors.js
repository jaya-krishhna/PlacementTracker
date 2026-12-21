// Typed AI errors shared by every provider. Messages never include prompts,
// email text or model output.
export class AiError extends Error {
  /**
   * @param {'rate_limited'|'unavailable'|'invalid_output'|'request'|'config'} kind
   * @param {string} message
   * @param {{ retryAfterMs?: number, status?: number }} [extra]
   */
  constructor(kind, message, extra = {}) {
    super(message);
    this.name = 'AiError';
    this.kind = kind;
    if (extra.retryAfterMs !== undefined) this.retryAfterMs = extra.retryAfterMs;
    if (extra.status !== undefined) this.status = extra.status;
  }
}