// Single OpenAPI registry and the Zod instance extended with `.openapi()`.
// Every module imports `z` from here so its schemas can carry docs metadata.
import { z } from 'zod';
import { extendZodWithOpenApi, OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { REFRESH_COOKIE_NAME } from '../../config/constants.js';

extendZodWithOpenApi(z);

export { z };

export const registry = new OpenAPIRegistry();

export const bearerAuth = registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
  description: 'Paste the accessToken returned by /api/auth/login (without "Bearer ").',
});

export const refreshCookieAuth = registry.registerComponent('securitySchemes', 'refreshCookie', {
  type: 'apiKey',
  in: 'cookie',
  name: REFRESH_COOKIE_NAME,
  description:
    'HttpOnly refresh cookie set by login/refresh. The browser sends it automatically; ' +
    'Swagger UI on the same origin works without extra steps.',
});

export const ErrorResponseSchema = registry.register(
  'ErrorResponse',
  z
    .object({
      error: z.object({
        code: z.string().openapi({ example: 'VALIDATION_ERROR' }),
        message: z.string().openapi({ example: 'Invalid request' }),
        details: z
          .array(z.object({ path: z.string(), message: z.string() }))
          .optional(),
        requestId: z.string().optional(),
      }),
    })
    .openapi({ description: 'Every error uses this shape.' }),
);

/** Builds the standard error response entries for a path definition. */
export function errorResponses(...statuses) {
  const descriptions = {
    400: 'Validation failed',
    401: 'Not authenticated or token invalid',
    403: 'Forbidden',
    404: 'Not found',
    409: 'Conflict',
    429: 'Rate limited (see Retry-After header)',
    500: 'Unexpected server error',
  };
  return Object.fromEntries(
    statuses.map((s) => [
      s,
      {
        description: descriptions[s] ?? 'Error',
        content: { 'application/json': { schema: ErrorResponseSchema } },
      },
    ]),
  );
}
