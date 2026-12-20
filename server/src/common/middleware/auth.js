// Bearer-token authentication. Verifies the access JWT and checks its
// tokenVersion against the user (so logout-all takes effect immediately).
// The check itself lives in the auth service; this file only handles HTTP.
import { AppError } from '../errors/AppError.js';
import { authService } from '../../modules/auth/auth.service.js';

export async function requireAuth(req, _res, next) {
  const header = req.get('authorization') ?? '';
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return next(AppError.unauthorized('UNAUTHORIZED', 'Missing or malformed Authorization header'));
  }
  try {
    req.auth = await authService.authenticateAccessToken(token);
    return next();
  } catch (err) {
    return next(err);
  }
}
