// Maps URLs to controllers and attaches middleware. No logic.
// Swagger metadata for these routes lives in auth.openapi.js.
import { Router } from 'express';
import { validate } from '../../common/middleware/validate.js';
import { requireAuth } from '../../common/middleware/auth.js';
import {
  createRegisterLimiter,
  createLoginLimiter,
  createAuthPerIpLimiter,
  createRefreshLimiter,
} from '../../common/middleware/rateLimit.js';
import { registerBody, loginBody, emptyObject } from './auth.validation.js';
import * as controller from './auth.controller.js';

export function createAuthRouter() {
  const router = Router();
  const authPerIp = createAuthPerIpLimiter();

  router.post(
    '/register',
    authPerIp,
    createRegisterLimiter(),
    validate({ body: registerBody, query: emptyObject }),
    controller.register,
  );
  router.post(
    '/login',
    authPerIp,
    createLoginLimiter(),
    validate({ body: loginBody, query: emptyObject }),
    controller.login,
  );
  router.post(
    '/refresh',
    createRefreshLimiter(),
    validate({ body: emptyObject, query: emptyObject }),
    controller.refresh,
  );
  router.post('/logout', validate({ body: emptyObject, query: emptyObject }), controller.logout);
  router.post(
    '/logout-all',
    requireAuth,
    validate({ body: emptyObject, query: emptyObject }),
    controller.logoutAll,
  );
  router.get('/me', requireAuth, validate({ query: emptyObject }), controller.me);

  return router;
}
