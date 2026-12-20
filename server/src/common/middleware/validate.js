// Zod validation middleware. Validated data is placed on `req.validated`
// (Express 5 makes req.query read-only, so we never overwrite req.*).
// Schemas should be strict objects so unknown keys are rejected.
import { AppError } from '../errors/AppError.js';

const LOCATIONS = ['params', 'query', 'body'];

export function validate(schemas) {
  return (req, _res, next) => {
    const validated = {};
    const issues = [];

    for (const location of LOCATIONS) {
      const schema = schemas[location];
      if (!schema) continue;
      const result = schema.safeParse(req[location] ?? {});
      if (result.success) {
        validated[location] = result.data;
      } else {
        for (const issue of result.error.issues) {
          // Only path + message: never echo the submitted value (could be a password).
          issues.push({ path: [location, ...issue.path].join('.'), message: issue.message });
        }
      }
    }

    if (issues.length > 0) {
      return next(AppError.badRequest('VALIDATION_ERROR', 'Invalid request', issues));
    }
    req.validated = validated;
    return next();
  };
}
