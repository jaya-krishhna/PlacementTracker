import { Router } from 'express';
import { requireAuth } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { emptyObject } from '../../common/validation/schemas.js';
import * as controller from './dashboard.controller.js';

export function createDashboardRouter() {
  const router = Router();
  router.get('/summary', requireAuth, validate({ query: emptyObject }), controller.summary);
  return router;
}