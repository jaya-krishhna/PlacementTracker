import { AppError } from '../errors/AppError.js';

export function notFound(req, _res, next) {
  next(AppError.notFound('ROUTE_NOT_FOUND', `No route for ${req.method} ${req.path}`));
}
