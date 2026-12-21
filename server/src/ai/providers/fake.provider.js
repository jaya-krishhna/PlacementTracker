// Deterministic provider for tests and offline demos (AI_PROVIDER=fake).
// Queue scripted steps with enqueue(); when the queue is empty it returns a
// canned confirmation result.
import { AiError } from './errors.js';
import { parseAndValidate } from './validateOutput.js';

const CANNED = Object.freeze({
  isJobRelated: true,
  emailType: 'CONFIRMATION',
  company: 'Example Co',
  role: 'Software Engineer',
  coreRole: 'Software Engineer',
  employmentType: 'unknown',
  suggestedStatus: 'APPLIED',
  stageDetail: null,
  nextAt: null,
  nextAtHasTime: false,
  nextType: null,
  actionRequired: false,
  actionNote: null,
  rejectionReason: null,
  location: null,
  summary: 'Fake extraction (AI_PROVIDER=fake): application received.',
  confidence: 0.5,
});

export class FakeProvider {
  constructor({ name = 'fake', model = 'fake-model' } = {}) {
    this.name = name;
    this.model = model;
    this.queue = [];
    this.calls = 0;
    this.lastRequest = null; // test-only, in memory
  }

  /**
   * Step: an object (returned as JSON), a string (raw model text),
   * an Error/AiError (thrown), or a function(request) returning one of those.
   */
  enqueue(...steps) {
    this.queue.push(...steps);
    return this;
  }

  async extract(request) {
    this.calls += 1;
    this.lastRequest = request;
    let step = this.queue.length > 0 ? this.queue.shift() : CANNED;
    if (typeof step === 'function') step = await step(request);
    if (step instanceof Error) throw step;
    const text = typeof step === 'string' ? step : JSON.stringify(step);
    return { data: parseAndValidate(text, request.schema), provider: this.name, model: this.model };
  }
}

export const fakeErrors = {
  rateLimited: (retryAfterMs) => new AiError('rate_limited', 'Fake rate limit', retryAfterMs ? { retryAfterMs } : {}),
  unavailable: () => new AiError('unavailable', 'Fake outage', { status: 503 }),
};