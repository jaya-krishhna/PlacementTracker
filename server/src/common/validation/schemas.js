// Small Zod schemas shared by every module's validation file.
import { z } from '../openapi/registry.js';

/** For endpoints that take no body / no query: anything sent is rejected. */
export const emptyObject = z.strictObject({});

/**
 * A MongoDB ObjectId as a 24-character hex string.
 * No regex flags here: OpenAPI patterns cannot carry flags, and a flag like
 * /i would leak into the spec as literal text ("...$/i") so Swagger UI's
 * client-side check would reject every id. Case is handled in the class instead.
 */
export const objectId = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, 'Invalid id')
  .openapi({ example: '6650f0c2a1b2c3d4e5f60718' });