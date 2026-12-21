// Two routers: POST /api/gmail/sync, and /api/emails (list, process, reprocess). No logic.
import { Router } from 'express';
import { requireAuth } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { createPerUserLimiter } from '../../common/middleware/rateLimit.js';
import { emptyObject } from '../../common/validation/schemas.js';
import { listEmailsQuery, processBody, emailIdParams } from './email.validation.js';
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
  const perUser = createPerUserLimiter(); // shared by process + reprocess
  router.get('/', requireAuth, validate({ query: listEmailsQuery }), controller.list);
  router.post('/process', requireAuth, perUser, validate({ body: processBody, query: emptyObject }), controller.process);
  router.post(
    '/:id/reprocess',
    requireAuth,
    perUser,
    validate({ params: emailIdParams, body: emptyObject, query: emptyObject }),
    controller.reprocess,
  );
  return router;
}