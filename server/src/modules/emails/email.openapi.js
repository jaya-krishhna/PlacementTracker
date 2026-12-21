import { registry, bearerAuth, errorResponses } from '../../common/openapi/registry.js';
import {
  listEmailsQuery,
  processBody,
  emailIdParams,
  EmailListResponse,
  SyncResponse,
  ProcessResponse,
  ReprocessResponse,
  applyBody,
  resolveBody,
  ApplyResponse,
  ResolveResponse,
} from './email.validation.js';

const json = (schema) => ({ content: { 'application/json': { schema } } });
const security = [{ [bearerAuth.name]: [] }];

registry.registerPath({
  method: 'post',
  path: '/api/gmail/sync',
  tags: ['Emails'],
  security,
  summary: 'Sync email metadata from your selected label',
  description:
    'Reads only the selected label (by ID) and stores From, Subject, Date and thread for new messages. ' +
    'The first run reads every page; later runs stop at already-known messages. Bodies are never fetched here. ' +
    '409 SYNC_IN_PROGRESS if one is already running, LABEL_NOT_SELECTED, GMAIL_NEEDS_RECONNECT; ' +
    '404 LABEL_NOT_FOUND if the label was deleted ("please reselect"). Limited to 10 per minute per user.',
  responses: { 200: { description: 'Sync summary (counts only)', ...json(SyncResponse) }, ...errorResponses(401, 404, 409, 429) },
});

registry.registerPath({
  method: 'get',
  path: '/api/emails',
  tags: ['Emails'],
  security,
  summary: 'Stored email records, newest first (paginated, status filter)',
  request: { query: listEmailsQuery },
  responses: { 200: { description: 'A page of emails', ...json(EmailListResponse) }, ...errorResponses(400, 401, 429) },
});

registry.registerPath({
  method: 'post',
  path: '/api/emails/process',
  tags: ['Emails'],
  security,
  summary: 'Send queued emails to the AI (oldest first)',
  description:
    'For each queued email: fetch the body, clean it, extract with the AI, validate, save only the result, discard the body. ' +
    'Not job related -> `ignored`; otherwise `extracted`. Invalid output is retried once per model; a failed email is retried ' +
    'on later runs, up to 3 attempts. If every AI model is rate limited, or the API key or model name is wrong, the run stops ' +
    '(stoppedReason) and the rest stay queued without using an attempt. ' +
    'Email text is sent to Google\'s Gemini API. Limited to 10 per minute per user.',
  request: { body: { required: false, ...json(processBody) } },
  responses: { 200: { description: 'Run summary (counts only)', ...json(ProcessResponse) }, ...errorResponses(400, 401, 409, 429) },
});

registry.registerPath({
  method: 'post',
  path: '/api/emails/{id}/reprocess',
  tags: ['Emails'],
  security,
  summary: 'Clear the AI result and extract this email again now',
  description: 'Allowed for extracted, failed, needs_review, and emails the AI judged not job related. 409 otherwise.',
  request: { params: emailIdParams },
  responses: { 200: { description: 'Run summary and the updated email', ...json(ReprocessResponse) }, ...errorResponses(400, 401, 404, 409, 429) },
});

registry.registerPath({
  method: 'post',
  path: '/api/emails/apply',
  tags: ['Emails'],
  security,
  summary: 'Create or update applications from extracted emails (oldest first)',
  description:
    'Matching uses the AI company and role (never the sender): thread match, then same company + same role, ' +
    'then the single open application when the email has no role. No match -> new application. ' +
    'Ambiguous, internship vs full-time, or a closed application -> needs_review. ' +
    'An email older than the last applied one only fills empty fields. Notes, package, job link and mode are never overwritten. ' +
    'Limited to 10 per minute per user.',
  request: { body: { required: false, ...json(applyBody) } },
  responses: { 200: { description: 'Run summary (counts only)', ...json(ApplyResponse) }, ...errorResponses(400, 401, 409, 429) },
});

registry.registerPath({
  method: 'patch',
  path: '/api/emails/{id}/resolve',
  tags: ['Emails'],
  security,
  summary: 'Resolve an email that needs review: link, create or dismiss',
  request: { params: emailIdParams, body: { required: true, ...json(resolveBody) } },
  responses: { 200: { description: 'The email and the application it now belongs to', ...json(ResolveResponse) }, ...errorResponses(400, 401, 404, 409, 429) },
});