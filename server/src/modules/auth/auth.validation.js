// Request schemas (strict: unknown keys are rejected) and response schemas
// used by Swagger. No database access here.
import { z } from '../../common/openapi/registry.js';
import { passwordPolicy } from '../../config/constants.js';

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Invalid email address').max(254))
  .openapi({ type: 'string', format: 'email', example: 'student@example.com' });

export const registerBody = z
  .strictObject({
    email,
    password: z
      .string()
      .min(passwordPolicy.minLength, `Password must be at least ${passwordPolicy.minLength} characters`)
      .max(passwordPolicy.maxLength, `Password must be at most ${passwordPolicy.maxLength} characters`)
      .openapi({ example: 'correct-horse-battery' }),
  })
  .openapi('RegisterRequest');

export const loginBody = z
  .strictObject({
    email,
    // No policy on login; just bound the size.
    password: z.string().min(1).max(passwordPolicy.maxLength).openapi({ example: 'correct-horse-battery' }),
  })
  .openapi('LoginRequest');

// Shared schema, re-exported so existing imports keep working.
export { emptyObject } from '../../common/validation/schemas.js';

// ---- Responses (documentation + tests) ----

export const PublicUser = z
  .object({
    id: z.string().openapi({ example: '6650f0c2a1b2c3d4e5f60718' }),
    email: z.string().openapi({ format: 'email', example: 'student@example.com' }),
    createdAt: z.string().openapi({ format: 'date-time' }),
  })
  .openapi('PublicUser');

export const UserResponse = z.object({ user: PublicUser }).openapi('UserResponse');

export const SessionResponse = z
  .object({
    accessToken: z.string().openapi({ description: 'JWT. Send as `Authorization: Bearer <token>`.' }),
    tokenType: z.literal('Bearer'),
    expiresIn: z.number().int().openapi({ description: 'Seconds until the access token expires', example: 900 }),
    user: PublicUser,
  })
  .openapi('SessionResponse');