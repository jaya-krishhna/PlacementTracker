// Two routers: POST /api/gmail/sync and GET /api/emails. No logic.
import { Router } from 'express';
import { requireAuth } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { createPerUserLimiter } from '../../common/middleware/rateLimit.js';
import { emptyObject } from '../../common/validation/schemas.js';
import { listEmailsQuery } from './email.validation.js';
import * as controller from './email.controller.js';

/** Mounted at /api/gmail/sync */
export function createSyncRouter() {
  const router = Router();
  router.post('/', requireAuth, createPerUserLimiter(), validate({ body: emptyObject, query: emptyObject }), controller.sync);
  return router;
}

/** Mounted at /api/emails */
export function createEmailRouter() {
  const router = Router();
  router.get('/', requireAuth, validate({ query: listEmailsQuery }), controller.list);
  return router;
}