// Swagger path definitions for /api/gmail.
import { z, registry, bearerAuth, errorResponses } from '../../common/openapi/registry.js';
import {
  selectLabelBody,
  disconnectQuery,
  ConnectUrlResponse,
  GmailStatusResponse,
  LabelsResponse,
  DisconnectResponse,
} from './gmail.validation.js';

const json = (schema) => ({ content: { 'application/json': { schema } } });
const security = [{ [bearerAuth.name]: [] }];
const tags = ['Gmail'];

registry.registerPath({
  method: 'get',
  path: '/api/gmail/connect',
  tags,
  security,
  summary: "Get Google's consent URL (read-only Gmail access)",
  description:
    'Returns a URL to open in the SAME browser. It also sets a short-lived HttpOnly nonce cookie ' +
    'that the callback checks. From Swagger: run this, then paste `url` into a new tab of this browser. ' +
    'Google shows an "unverified app" warning for apps in testing: click Advanced, then Continue.',
  responses: {
    200: { description: 'Consent URL', ...json(ConnectUrlResponse) },
    ...errorResponses(401, 429),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/gmail/callback',
  tags,
  summary: 'OAuth callback (called by Google, not by clients)',
  description:
    'Verifies the signed state and nonce cookie, exchanges the code, stores the encrypted refresh token, ' +
    'then redirects to APP_BASE_URL/settings/gmail?gmail=connected or ?gmail=error&reason=<code>. ' +
    'Reasons: access_denied, google_error, invalid_state, missing_code, missing_scope, no_refresh_token, exchange_failed.',
  request: {
    query: z.object({
      code: z.string().optional(),
      state: z.string().optional(),
      error: z.string().optional(),
    }),
  },
  responses: { 302: { description: 'Redirect to the frontend' } },
});

registry.registerPath({
  method: 'get',
  path: '/api/gmail/status',
  tags,
  security,
  summary: 'Connection status and selected label',
  responses: {
    200: { description: 'Status (connected=false when no account is linked)', ...json(GmailStatusResponse) },
    ...errorResponses(401, 429),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/gmail/labels',
  tags,
  security,
  summary: 'Your own Gmail labels (system labels excluded)',
  description: '409 GMAIL_NOT_CONNECTED or GMAIL_NEEDS_RECONNECT when access is missing or revoked.',
  responses: {
    200: { description: 'Labels sorted by name', ...json(LabelsResponse) },
    ...errorResponses(401, 409, 429),
  },
});

registry.registerPath({
  method: 'put',
  path: '/api/gmail/label',
  tags,
  security,
  summary: 'Choose the label to read (stores the label ID)',
  request: { body: { required: true, ...json(selectLabelBody) } },
  responses: {
    200: { description: 'Updated status', ...json(GmailStatusResponse) },
    ...errorResponses(400, 401, 404, 409, 429),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/api/gmail/connection',
  tags,
  security,
  summary: 'Disconnect Gmail (revokes the token at Google)',
  request: { query: disconnectQuery },
  responses: {
    200: { description: 'Disconnected', ...json(DisconnectResponse) },
    ...errorResponses(400, 401, 409, 429),
  },
});