import { registry, bearerAuth, errorResponses } from '../../common/openapi/registry.js';
import {
  listSendersQuery,
  addSenderBody,
  updateSenderBody,
  senderIdParams,
  SenderListResponse,
  SenderChangeResponse,
} from './sender.validation.js';

const json = (schema) => ({ content: { 'application/json': { schema } } });
const security = [{ [bearerAuth.name]: [] }];
const tags = ['Senders'];

registry.registerPath({
  method: 'get',
  path: '/api/gmail/senders',
  tags,
  security,
  summary: 'Senders detected under your label (filter by status for the Pending/Approved/Excluded tabs)',
  request: { query: listSendersQuery },
  responses: { 200: { description: 'Senders, most emails first', ...json(SenderListResponse) }, ...errorResponses(400, 401, 429) },
});

registry.registerPath({
  method: 'post',
  path: '/api/gmail/senders',
  tags,
  security,
  summary: 'Add a sender manually (address or domain)',
  description: 'Existing emails from this sender are re-evaluated immediately.',
  request: { body: { required: true, ...json(addSenderBody) } },
  responses: { 201: { description: 'Added', ...json(SenderChangeResponse) }, ...errorResponses(400, 401, 409, 429) },
});

registry.registerPath({
  method: 'patch',
  path: '/api/gmail/senders/{id}',
  tags,
  security,
  summary: 'Approve, exclude or reset a sender',
  description:
    'Approved: its waiting emails become `queued`. Excluded: they become `ignored`. ' +
    'An address rule beats a domain rule; at the same level exclusion beats approval; a domain covers its subdomains. ' +
    'Emails already sent to the AI are never changed.',
  request: { params: senderIdParams, body: { required: true, ...json(updateSenderBody) } },
  responses: { 200: { description: 'Updated', ...json(SenderChangeResponse) }, ...errorResponses(400, 401, 404, 429) },
});