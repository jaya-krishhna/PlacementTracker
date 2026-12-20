import { registry, bearerAuth, errorResponses } from '../../common/openapi/registry.js';
import { listEmailsQuery, EmailListResponse, SyncResponse } from './email.validation.js';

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