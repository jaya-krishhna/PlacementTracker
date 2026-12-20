// Swagger path definitions for /api/applications (from the same Zod schemas).
import { registry, bearerAuth, errorResponses } from '../../common/openapi/registry.js';
import {
  createApplicationBody,
  updateApplicationBody,
  applicationIdParams,
  listApplicationsQuery,
  ApplicationResponse,
  ApplicationListResponse,
} from './application.validation.js';

const json = (schema) => ({ content: { 'application/json': { schema } } });
const security = [{ [bearerAuth.name]: [] }];
const tags = ['Applications'];

registry.registerPath({
  method: 'post',
  path: '/api/applications',
  tags,
  security,
  summary: 'Create an application (manual)',
  description:
    'Dates accept `YYYY-MM-DD` (stored as midnight in DEFAULT_TIMEZONE, `nextAtHasTime=false`) ' +
    'or an ISO 8601 date-time with offset (`nextAtHasTime=true`). A terminal status ' +
    '(ACCEPTED, REJECTED, WITHDRAWN) clears the deadline and action fields.',
  request: { body: { required: true, ...json(createApplicationBody) } },
  responses: {
    201: { description: 'Created', ...json(ApplicationResponse) },
    ...errorResponses(400, 401, 429),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/applications',
  tags,
  security,
  summary: 'List applications (search, status filter, sort, pagination)',
  request: { query: listApplicationsQuery },
  responses: {
    200: { description: 'A page of applications', ...json(ApplicationListResponse) },
    ...errorResponses(400, 401, 429),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/applications/{id}',
  tags,
  security,
  summary: 'Get one application',
  request: { params: applicationIdParams },
  responses: {
    200: { description: 'The application', ...json(ApplicationResponse) },
    ...errorResponses(400, 401, 404, 429),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/applications/{id}',
  tags,
  security,
  summary: 'Update an application (send only the fields to change; null clears a field)',
  request: { params: applicationIdParams, body: { required: true, ...json(updateApplicationBody) } },
  responses: {
    200: { description: 'Updated', ...json(ApplicationResponse) },
    ...errorResponses(400, 401, 404, 429),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/api/applications/{id}',
  tags,
  security,
  summary: 'Delete an application',
  request: { params: applicationIdParams },
  responses: { 204: { description: 'Deleted' }, ...errorResponses(400, 401, 404, 429) },
});