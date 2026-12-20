// Central error handler: one consistent JSON shape for every error.
// { error: { code, message, details?, requestId? } }
import { AppError } from '../errors/AppError.js';
import { isDuplicateKeyError } from '../utils/mongo.js';
import { logger } from '../logger.js';

function normalise(err) {
  if (err instanceof AppError) return err;

  // express.json() failures
  if (err?.type === 'entity.parse.failed') {
    return AppError.badRequest('INVALID_JSON', 'Request body is not valid JSON');
  }
  if (err?.type === 'entity.too.large') {
    return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  }
  if (isDuplicateKeyError(err)) {
    return AppError.conflict('DUPLICATE', 'Resource already exists');
  }
  if (err?.name === 'CastError') {
    return AppError.badRequest('INVALID_ID', 'Invalid identifier');
  }
  return null;
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  const known = normalise(err);
  const appError = known ?? new AppError(500, 'INTERNAL_ERROR', 'Something went wrong');

  if (!known) {
    // Unexpected: log the error object (stack), never the request body.
    logger.error({ err, requestId: req.id, method: req.method, path: req.path }, 'Unhandled error');
  }

  const body = { error: { code: appError.code, message: appError.message } };
  if (appError.details !== undefined) body.error.details = appError.details;
  if (req.id) body.error.requestId = String(req.id);

  res.status(appError.statusCode).json(body);
}
