// Swagger path definitions for /api/auth, generated from the same Zod schemas
// the validation middleware uses. Imports nothing that needs env or a DB.
import { z, registry, bearerAuth, refreshCookieAuth, errorResponses } from '../../common/openapi/registry.js';
import { registerBody, loginBody, UserResponse, SessionResponse } from './auth.validation.js';

const json = (schema) => ({ content: { 'application/json': { schema } } });

// Response headers must be a Zod OBJECT (which zod-to-openapi converts) or a
// plain OpenAPI headers object. A raw Zod schema nested inside a plain object
// is NOT converted and leaks into the spec, which breaks Swagger UI.
const setCookieHeader = z.object({
  'Set-Cookie': z.string().openapi({
    description: 'pt_refresh=<token>; HttpOnly; SameSite=Strict; Path=/api/auth',
  }),
});

registry.registerPath({
  method: 'post',
  path: '/api/auth/register',
  tags: ['Auth'],
  summary: 'Create an account',
  request: { body: { required: true, ...json(registerBody) } },
  responses: {
    201: { description: 'Account created (log in next)', ...json(UserResponse) },
    ...errorResponses(400, 409, 429),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/auth/login',
  tags: ['Auth'],
  summary: 'Log in: returns an access token and sets the refresh cookie',
  request: { body: { required: true, ...json(loginBody) } },
  responses: {
    200: { description: 'Logged in', headers: setCookieHeader, ...json(SessionResponse) },
    ...errorResponses(400, 401, 429),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/auth/refresh',
  tags: ['Auth'],
  summary: 'Rotate the refresh cookie and get a new access token',
  description:
    'Uses the HttpOnly `pt_refresh` cookie. The old refresh token is revoked. ' +
    'Presenting an already-used token revokes the whole login family.',
  security: [{ [refreshCookieAuth.name]: [] }],
  responses: {
    200: { description: 'New session', headers: setCookieHeader, ...json(SessionResponse) },
    ...errorResponses(401, 429),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/auth/logout',
  tags: ['Auth'],
  summary: 'Log out this session (revokes the current refresh-token family)',
  security: [{ [refreshCookieAuth.name]: [] }],
  responses: { 204: { description: 'Logged out; cookie cleared' }, ...errorResponses(429) },
});

registry.registerPath({
  method: 'post',
  path: '/api/auth/logout-all',
  tags: ['Auth'],
  summary: 'Log out everywhere (revokes all sessions and current access tokens)',
  security: [{ [bearerAuth.name]: [] }],
  responses: { 204: { description: 'All sessions revoked' }, ...errorResponses(401, 429) },
});

registry.registerPath({
  method: 'get',
  path: '/api/auth/me',
  tags: ['Auth'],
  summary: 'Current user',
  security: [{ [bearerAuth.name]: [] }],
  responses: { 200: { description: 'The logged-in user', ...json(UserResponse) }, ...errorResponses(401, 429) },
});