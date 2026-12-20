// Shared enums: the single source for both Mongoose schemas and Zod schemas.
// No env, no I/O, so it is safe to import anywhere (including the OpenAPI build).

export const APPLICATION_STATUSES = Object.freeze([
  'APPLIED',
  'SCREENING',
  'TEST',
  'INTERVIEW',
  'ACCEPTED', // selected, offer received or accepted (there is no OFFER status)
  'REJECTED',
  'WITHDRAWN',
]);

export const TERMINAL_STATUSES = Object.freeze(['ACCEPTED', 'REJECTED', 'WITHDRAWN']);

export const EMPLOYMENT_TYPES = Object.freeze(['internship', 'full_time', 'unknown']);

export const APPLICATION_MODES = Object.freeze([
  'OnCampus',
  'OffCampus',
  'Referral',
  'JobPortal',
  'Unknown',
]);

export const APPLICATION_SOURCES = Object.freeze(['manual', 'email']);

// ---- Phase 4: senders and email events ----

export const SENDER_RULE_KINDS = Object.freeze(['address', 'domain']);
export const SENDER_RULE_STATUSES = Object.freeze(['pending', 'approved', 'excluded']);
export const SENDER_RULE_SOURCES = Object.freeze(['detected', 'manual']);

// pending_sender -> queued -> processing -> extracted -> applied,
// with side exits needs_review, ignored and failed.
export const EMAIL_EVENT_STATUSES = Object.freeze([
  'pending_sender',
  'queued',
  'processing',
  'extracted',
  'applied',
  'needs_review',
  'ignored',
  'failed',
]);