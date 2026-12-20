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